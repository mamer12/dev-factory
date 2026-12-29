/**
 * The only place that knows Claude Code's own files. They are internal and undocumented, so a format
 * change should break here and nowhere else. Read-only: this module never writes.
 *
 *   ~/.claude/sessions/<pid>.json                       running sessions, idle or busy
 *   ~/.claude/projects/<slug>/<session>.jsonl           main transcript
 *   ~/.claude/projects/<slug>/<session>/subagents/      agent-<id>.jsonl and agent-<id>.meta.json,
 *                                                       also nested in workflows/<run>/
 *   ~/.config/Claude/claude-code-sessions/ (desktop)    titles and short summaries
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { AgentSource, ProjectRecord, SessionRecord, SubagentRecord } from './types.ts';
import { readTalk, type Talk } from './talk.ts';
import { parseLine, readCwd, readTail, type TailFacts } from './transcript.ts';

export interface ClaudePaths {
  claudeDir: string;
  desktopDir: string;
  isAlive: (pid: number) => boolean;
  /** Started by this app itself. */
  isOurs: (pid: number) => boolean;
  /** Folder slugs to skip entirely, for example background tools that also run on Claude Code. */
  ignore: RegExp;
}

const MOST_PARENTS = 4;
/** Follows a process up to the one that started it. */
function isOurs(pid: number): boolean {
  let at = pid;
  for (let i = 0; i < MOST_PARENTS && at > 1; i++) {
    try {
      const stat = readFileSync(`/proc/${at}/stat`, 'utf8');
      at = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]); // the name before it may hold spaces and brackets
    } catch { return false; } // it has just ended
    if (at === process.pid) return true;
  }
  return false;
}

export const defaultPaths = (): ClaudePaths => ({
  claudeDir: process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'),
  desktopDir: join(homedir(), '.config', 'Claude', 'claude-code-sessions'),
  isAlive: (pid) => existsSync(`/proc/${pid}`),
  isOurs,
  ignore: /claude-mem-observer/,
});

/** A finished agent's transcript may be flushed just after its meta file. Later writes mean it was resumed. */
const FLUSH_MS = 20_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

const isTranscript = (f: string): boolean => f.endsWith('.jsonl') && UUID.test(f.slice(0, -6));

type Json = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

async function list(dir: string): Promise<string[]> {
  return readdir(dir).catch(() => []);
}

interface LiveProcess { status: 'busy' | 'idle'; cwd: string; name: string; elsewhere: boolean }
interface DesktopNote { title: string; summary: string; needsAnswer: boolean; folders: string[]; model: string }

export class ClaudeCodeSource implements AgentSource {
  readonly #paths: ClaudePaths;
  readonly #json = new Map<string, { mtime: number; value: Json | null }>();
  readonly #tails = new Map<string, { mtime: number; value: TailFacts }>();
  readonly #cwds = new Map<string, string>();

  constructor(paths: ClaudePaths = defaultPaths()) {
    this.#paths = paths;
  }

  async projects(): Promise<ProjectRecord[]> {
    const found = await Promise.all((await this.#slugs()).map(async (slug) => {
      const dir = join(this.#paths.claudeDir, 'projects', slug);
      const files = (await list(dir)).filter(isTranscript).map((f) => join(dir, f));
      const times = await Promise.all(files.map(async (f) => (await stat(f).catch(() => null))?.mtimeMs ?? 0));
      const lastActiveAt = Math.max(0, ...times);
      // Some transcripts hold only a title, so ask the next newest until one names its folder.
      const newestFirst = files.map((f, i) => ({ f, t: times[i]! })).sort((a, b) => b.t - a.t);
      let cwd = '';
      for (const { f } of newestFirst) if ((cwd = await this.#cwd(f))) break;
      return cwd ? { cwd, lastActiveAt, sessionCount: files.length } : null;
    }));
    return found.filter((p) => p !== null);
  }

  async #slugs(): Promise<string[]> {
    return (await list(join(this.#paths.claudeDir, 'projects'))).filter((s) => !this.#paths.ignore.test(s));
  }

  async sessions(since: number): Promise<SessionRecord[]> {
    const [live, notes, projects] = await Promise.all([this.#live(), this.#desktopNotes(), this.#slugs()]);
    const found = await Promise.all(projects.map(async (slug) => {
      const dir = join(this.#paths.claudeDir, 'projects', slug);
      const files = (await list(dir)).filter(isTranscript);
      return Promise.all(files.map((f) => this.#session(join(dir, f), since, live, notes)));
    }));
    return found.flat().filter((s) => s !== null);
  }

  async subagents(session: SessionRecord): Promise<SubagentRecord[]> {
    const root = this.#folders.get(session.id);
    if (!root) return [];
    const runs = await list(join(root, 'workflows'));
    const dirs = [root, ...runs.map((r) => join(root, 'workflows', r))];
    const found = await Promise.all(dirs.map(async (dir) => {
      const metas = (await list(dir)).filter((f) => f.startsWith('agent-') && f.endsWith('.meta.json'));
      return Promise.all(metas.map((f) => this.#subagent(join(dir, f), session.id)));
    }));
    return found.flat().filter((a) => a !== null);
  }

  readonly #folders = new Map<string, string>();
  /** Only the last one that was opened: a conversation is not kept around longer than it is looked at. */
  #talk: { path: string; version: number; talk: Talk } | null = null;

  async talk(sessionId: string): Promise<(Talk & { version: number }) | null> {
    const folder = this.#folders.get(sessionId);
    if (!folder) return null;
    const path = `${dirname(folder)}.jsonl`;
    const info = await stat(path).catch(() => null);
    if (!info) return null;
    if (this.#talk?.path !== path || this.#talk.version !== info.mtimeMs) this.#talk = { path, version: info.mtimeMs, talk: await readTalk(path) };
    return { ...this.#talk.talk, version: this.#talk.version };
  }

  async #session(
    path: string, since: number, live: Map<string, LiveProcess>, notes: Map<string, DesktopNote>,
  ): Promise<SessionRecord | null> {
    const id = basename(path, '.jsonl');
    const info = await stat(path).catch(() => null);
    const running = live.get(id);
    if (!info || (!running && info.mtimeMs < since)) return null;
    this.#folders.set(id, join(dirname(path), id, 'subagents'));
    const note = notes.get(id);
    const cwd = await this.#cwd(path, [...(note?.folders ?? []), running?.cwd ?? '']);
    const tail = await this.#tail(path, info.mtimeMs);
    return {
      id, cwd,
      title: note?.title || tail.title || running?.name || '',
      summary: note?.summary ?? '',
      needsAnswer: note?.needsAnswer ?? false,
      model: tail.model || note?.model || '',
      live: running?.status ?? null,
      elsewhere: running?.elsewhere ?? false,
      lastTool: tail.lastTool,
      lastActiveAt: info.mtimeMs,
      startedAt: info.birthtimeMs || info.ctimeMs,
      memoryTokens: tail.memoryTokens,
    };
  }

  async #subagent(metaPath: string, sessionId: string): Promise<SubagentRecord | null> {
    const logPath = metaPath.replace(/\.meta\.json$/, '.jsonl');
    const [metaInfo, logInfo] = await Promise.all([metaPath, logPath].map((p) => stat(p).catch(() => null)));
    if (!metaInfo) return null;
    const meta = await this.#readJson(metaPath, metaInfo.mtimeMs);
    if (!meta) return null;
    const lastActiveAt = logInfo?.mtimeMs ?? metaInfo.mtimeMs;
    const ended = meta.finished === true || meta.stoppedByUser === true;
    const finished = ended && lastActiveAt <= metaInfo.mtimeMs + FLUSH_MS;
    const tail = logInfo ? await this.#tail(logPath, logInfo.mtimeMs) : null;
    return {
      id: basename(metaPath).slice('agent-'.length, -'.meta.json'.length),
      sessionId,
      parentId: text(meta.parentAgentId) || null,
      description: text(meta.description) || text(meta.workflowPhase),
      agentType: text(meta.agentType) || null,
      model: tail?.model || text(meta.model),
      finished,
      lastTool: tail?.lastTool ?? null,
      startedAt: logInfo?.birthtimeMs || metaInfo.birthtimeMs || lastActiveAt,
      lastActiveAt,
      finishedAt: finished ? metaInfo.mtimeMs : null,
    };
  }

  async #live(): Promise<Map<string, LiveProcess>> {
    const dir = join(this.#paths.claudeDir, 'sessions');
    const out = new Map<string, LiveProcess>();
    for (const file of (await list(dir)).filter((f) => /^\d+\.json$/.test(f))) {
      const pid = Number(file.slice(0, -5));
      if (!this.#paths.isAlive(pid)) continue; // left behind by a crash
      const row = await this.#fresh(join(dir, file));
      const id = text(row?.sessionId);
      if (!row || !id) continue;
      const also = out.get(id); // two programs can hold the same one
      const isBusy = row.status === 'busy' || also?.status === 'busy';
      out.set(id, { status: isBusy ? 'busy' : 'idle', cwd: text(row.cwd), name: text(row.name), elsewhere: also?.elsewhere === true || !this.#paths.isOurs(pid) });
    }
    return out;
  }

  async #desktopNotes(): Promise<Map<string, DesktopNote>> {
    const out = new Map<string, DesktopNote>();
    const root = this.#paths.desktopDir;
    for (const account of await list(root)) {
      for (const org of await list(join(root, account))) {
        const dir = join(root, account, org);
        const files = (await list(dir)).filter((f) => f.startsWith('local_') && f.endsWith('.json'));
        const rows = await Promise.all(files.map((f) => this.#fresh(join(dir, f))));
        for (const row of rows) {
          const id = text(row?.cliSessionId);
          if (!row || !id) continue;
          const post = (row.postTurnSummary ?? {}) as Json;
          out.set(id, {
            title: text(row.title),
            summary: text(post.status_detail),
            needsAnswer: post.status_category === 'blocked' && text(post.needs_action) !== '',
            folders: [text(row.cwd), text(row.originCwd)],
            model: text(row.model),
          });
        }
      }
    }
    return out;
  }

  async #fresh(path: string): Promise<Json | null> {
    const info = await stat(path).catch(() => null);
    return info ? this.#readJson(path, info.mtimeMs) : null;
  }

  async #readJson(path: string, mtime: number): Promise<Json | null> {
    const hit = this.#json.get(path);
    if (hit?.mtime === mtime) return hit.value;
    const value = parseLine(await readFile(path, 'utf8').catch(() => ''));
    // A file caught mid-write keeps its last good value and is read again next time.
    if (!value) return hit?.value ?? null;
    this.#json.set(path, { mtime, value });
    return value;
  }

  async #tail(path: string, mtime: number): Promise<TailFacts> {
    const hit = this.#tails.get(path);
    if (hit?.mtime === mtime) return hit.value;
    const read = await readTail(path).catch(() => null);
    if (!read) return hit?.value ?? { model: '', lastTool: null, memoryTokens: null, title: '' };
    const value = { ...read, title: read.title || hit?.value.title || '', model: read.model || hit?.value.model || '' };
    this.#tails.set(path, { mtime, value });
    return value;
  }

  async #cwd(path: string, hints: readonly string[] = []): Promise<string> {
    const hit = this.#cwds.get(path);
    if (hit) return hit;
    const cwd = await readCwd(path, basename(dirname(path)), hints).catch(() => '');
    if (cwd) this.#cwds.set(path, cwd);
    return cwd;
  }
}
