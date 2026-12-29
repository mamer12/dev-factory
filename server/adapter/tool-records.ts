import { existsSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChatLine } from '../../shared/types.ts';
import { activityName } from '../../shared/text.ts';
import { addDid, said, type Talk, typed } from './talk.ts';
import type { AgentSource, ProjectRecord, SessionRecord, SubagentRecord } from './types.ts';

/** Other AI tools keep their records in a small database. It is only ever opened for reading, and only the columns named here are read. */
type Row = Record<string, unknown>;
type Ask = (sql: string, ...values: (string | number)[]) => Row[];

const MOST_SESSIONS = 300;
const MOST_HELPERS = 200;
const MOST_MESSAGES = 200;
const MOST_TEXT = 100_000;
/** Without a sign of life for this long, a job that never said it was done has been stopped. */
const STILL_RUNNING = 10 * 60_000;
/** Codex writes down when a chat last changed, but not whether it is done. */
const JUST_NOW = 90_000;
/** How long to wait while the tool itself is writing. */
const LOCKED_MS = 200;
const DAY = 24 * 60 * 60_000;

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const number = (v: unknown): number => (typeof v === 'number' ? v : 0);
const json = (v: unknown): Row => { try { const made: unknown = JSON.parse(text(v)); return typeof made === 'object' && made !== null ? made as Row : {}; } catch { return {}; } };

interface Sqlite { DatabaseSync: new (path: string, options: { readOnly: boolean; timeout: number }) => { prepare(sql: string): { all(...values: (string | number)[]): Row[] }; close(): void } }
const sqlite = (): Sqlite | undefined => (process as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule?.('node:sqlite') as Sqlite | undefined;
/** Node 20 cannot open these databases. */
export const canReadRecords = (): boolean => sqlite() !== undefined;

export function reading<T>(path: string, none: T, read: (ask: Ask) => T): T {
  const lite = sqlite();
  if (!lite || !existsSync(path)) return none;
  const book = new lite.DatabaseSync(path, { readOnly: true, timeout: LOCKED_MS });
  try { return read((sql, ...values) => book.prepare(sql).all(...values)); } finally { book.close(); }
}

const TOOLS: Readonly<Record<string, string>> = { bash: 'Bash', read: 'Read', edit: 'Edit', apply_patch: 'Edit', write: 'Write', grep: 'Grep', glob: 'Glob', task: 'Task', skill: 'Skill', websearch: 'WebSearch', webfetch: 'WebFetch', todowrite: 'TodoWrite', question: 'AskUserQuestion' };
export const toolWord = (name: string): string => TOOLS[name] ?? name;
const record = (r: Partial<SessionRecord> & Pick<SessionRecord, 'id' | 'cwd' | 'startedAt' | 'lastActiveAt'>): SessionRecord => (
  { title: '', summary: '', needsAnswer: false, model: '', live: null, elsewhere: true, lastTool: null, memoryTokens: null, ...r });
/** Programs start many short jobs in throw-away folders. Those are not projects. */
const isLasting = ({ cwd }: { cwd: string }): boolean => !cwd.startsWith(`${tmpdir()}/`);
const project = (r: Row): ProjectRecord => ({ cwd: text(r.cwd), lastActiveAt: number(r.at), sessionCount: number(r.n) });

/** One damaged row must not make the whole question fail. */
const field = (path: string): string => `json_extract(case when json_valid(data) then data end, '$.${path}')`;
const TEAM = 'with recursive team(id) as (select id from session where parent_id = ? union select s.id from session s join team t on s.parent_id = t.id)';

export class OpenCodeSource implements AgentSource {
  readonly #path: string;
  readonly #now: () => number;
  constructor(path = join(homedir(), '.local/share/opencode/opencode.db'), now: () => number = Date.now) { this.#path = path; this.#now = now; }

  async projects(): Promise<ProjectRecord[]> {
    return reading(this.#path, [], (ask) => ask('select directory cwd, max(time_updated) at, count(*) n from session where parent_id is null group by directory').map(project).filter(isLasting));
  }

  async sessions(since: number): Promise<SessionRecord[]> {
    return reading(this.#path, [], (ask) => ask(
      `select id, directory cwd, title, model, time_created born,
        max(time_updated, coalesce((select max(k.time_updated) from session k where k.parent_id = session.id), 0)) at
       from session where parent_id is null and time_archived is null and at >= ? order by at desc limit ${MOST_SESSIONS}`, since,
    ).map((r) => {
      const { busy, asks, isUnsure, tool } = this.#last(ask, text(r.id), number(r.at));
      // A helper cannot reach you by itself, so its question counts as one from the lead.
      const isAsking = asks || this.#teamAsks(ask, text(r.id), number(r.at));
      return record({
        id: text(r.id), cwd: text(r.cwd), title: /^New session/.test(text(r.title)) ? '' : text(r.title), model: text(json(r.model).id), company: text(json(r.model).providerID),
        live: busy && !isAsking ? 'busy' : null, isUnsure, needsAnswer: isAsking, lastTool: tool, startedAt: number(r.born), lastActiveAt: number(r.at),
      });
    }).filter(isLasting));
  }

  async subagents(session: SessionRecord): Promise<SubagentRecord[]> {
    return reading(this.#path, [], (ask) => ask(
      `${TEAM} select id, parent_id, title, agent, model, time_created born, time_updated at from session where id in team order by at desc limit ${MOST_HELPERS}`, session.id,
    ).map((r) => {
      const { isDone, tool } = this.#last(ask, text(r.id), number(r.at));
      return {
        id: text(r.id), sessionId: session.id, parentId: text(r.parent_id) === session.id ? null : text(r.parent_id), description: text(r.title).replace(/ \(@[^)]{1,60} subagent\)$/, ''),
        agentType: text(r.agent) || null, model: text(json(r.model).id), finished: isDone, lastTool: tool, startedAt: number(r.born), lastActiveAt: number(r.at), finishedAt: isDone ? number(r.at) : null,
      };
    }));
  }

  /** What was said, and only for a chat someone opened. What the tools were given or found is never read. */
  async talk(sessionId: string): Promise<(Talk & { version: number }) | null> {
    return reading(this.#path, null, (ask) => {
      const [session] = ask('select time_updated at from session where id = ? and parent_id is null', sessionId);
      if (!session) return null;
      const messages = ask(`select id, time_created at, ${field('role')} role from message where session_id = ? order by time_created desc, id desc limit ${MOST_MESSAGES + 1}`, sessionId);
      const shown = messages.slice(0, MOST_MESSAGES).toReversed();
      let lines: ChatLine[] = [];
      for (const m of shown) {
        const parts = ask(`select id, ${field('type')} type, ${field('tool')} tool, case when ${field('type')} = 'text' and ${field('synthetic')} is null then substr(${field('text')}, 1, ${MOST_TEXT}) end words
          from part where message_id = ? and ${field('type')} in ('text', 'tool') order by time_created, id`, text(m.id));
        for (const p of parts) {
          if (p.type === 'tool') { if (m.role === 'assistant') lines = addDid(lines, activityName(toolWord(text(p.tool))), text(p.id), number(m.at)); continue; }
          const words = m.role === 'user' ? typed(text(p.words)) : said(text(p.words));
          if (words) lines = [...lines, { id: text(p.id), who: m.role === 'user' ? 'you' : 'them', text: words, at: number(m.at) }];
        }
      }
      return { lines, isCut: messages.length > MOST_MESSAGES, version: number(session.at) };
    });
  }

  #teamAsks(ask: Ask, id: string, at: number): boolean {
    const since = this.#now() - DAY;
    if (at < since) return false;
    return ask(`${TEAM} select id, time_updated at from session where id in team and time_updated >= ? order by at desc limit ${MOST_HELPERS}`, id, since).some((r) => this.#last(ask, text(r.id), number(r.at)).asks);
  }

  /** Only whether the last turn is done and which kind of tool it used, never what was said. */
  #last(ask: Ask, id: string, at: number): { busy: boolean; asks: boolean; isDone: boolean; isUnsure: boolean; tool: string | null } {
    const [last] = ask(`select id, ${field('time.completed')} done, ${field('error.name')} error, ${field('finish')} finish from message where session_id = ? order by time_created desc limit 1`, id);
    // After a tool was used there is always one more answer to come.
    if (last?.done && !last.error && last.finish !== 'tool-calls') return { busy: false, asks: false, isDone: true, isUnsure: false, tool: null };
    const quiet = this.#now() - at;
    // Stopped, broken off, or left behind long ago: over, but nobody can say it was finished.
    if (last?.error || quiet > DAY) return { busy: false, asks: false, isDone: false, isUnsure: true, tool: null };
    if (!last) return { busy: quiet < STILL_RUNNING, asks: false, isDone: false, isUnsure: quiet >= STILL_RUNNING, tool: null };
    const [part] = ask(`select ${field('tool')} tool, ${field('state.status')} status from part where message_id = ? and ${field('type')} = 'tool' order by time_created desc limit 1`, text(last.id));
    const tool = text(part?.tool);
    // Its tool was refused, and nothing came after that.
    if (last.done && !last.error && part?.status === 'error') return { busy: false, asks: false, isDone: false, isUnsure: true, tool: null };
    const asks = tool === 'question' && part?.status === 'running';
    const busy = !asks && quiet < STILL_RUNNING;
    return { busy, asks, isDone: false, isUnsure: !busy && !asks, tool: tool ? toolWord(tool) : null };
  }
}

/** Codex numbers its database, so the newest one counts. */
function newestState(folder: string): string {
  const numbers = existsSync(folder) ? readdirSync(folder).flatMap((f) => { const n = /^state_(\d{1,4})\.sqlite$/.exec(f)?.[1]; return n ? [Number(n)] : []; }) : [];
  return join(folder, `state_${numbers.length ? Math.max(...numbers) : 0}.sqlite`);
}

/** A chat without a name of its own is called after your first message. That is a prompt, so it stays where it is. */
const OWN_TITLE = "case when first_user_message <> '' and instr(first_user_message, substr(title, 1, 30)) = 0 then title end";
/** Older versions have no names yet. */
const ownName = (ask: Ask): string => (ask("select 1 from pragma_table_info('threads') where name = 'name'").length ? `coalesce(nullif(name, ''), ${OWN_TITLE}, '')` : `coalesce(${OWN_TITLE}, '')`);
const HELPER = "source like '{\"subagent\"%'";
const spawn = (source: unknown): Row => { const sub = json(source).subagent as Row | undefined; return (sub?.thread_spawn as Row | undefined) ?? {}; };

export class CodexSource implements AgentSource {
  readonly #folder: string;
  readonly #now: () => number;
  constructor(folder = join(homedir(), '.codex'), now: () => number = Date.now) { this.#folder = folder; this.#now = now; }

  async projects(): Promise<ProjectRecord[]> {
    return reading(newestState(this.#folder), [], (ask) => ask(`select cwd, max(updated_at) * 1000 at, count(*) n from threads where not (${HELPER}) group by cwd`).map(project).filter(isLasting));
  }

  async sessions(since: number): Promise<SessionRecord[]> {
    return reading(newestState(this.#folder), [], (ask) => {
      const team = this.#helpers(ask);
      /** When someone in the team last did something. A lead that waits for its team writes nothing itself. */
      const teamAt = new Map<string, number>();
      for (const h of team) teamAt.set(h.lead, Math.max(teamAt.get(h.lead) ?? 0, h.at));
      const awake = [...teamAt].filter(([, at]) => at >= since).map(([id]) => id);
      return ask(
        `select id, cwd, ${ownName(ask)} title, model, created_at * 1000 born, updated_at * 1000 at from threads
         where archived = 0 and not (${HELPER}) and (updated_at * 1000 >= ? or id in (${awake.map(() => '?').join()})) order by updated_at desc limit ${MOST_SESSIONS}`, since, ...awake,
      ).map((r) => {
        const at = Math.max(number(r.at), teamAt.get(text(r.id)) ?? 0);
        const busy = this.#now() - at < JUST_NOW;
        return record({ id: text(r.id), cwd: text(r.cwd), title: text(r.title), model: text(r.model), live: busy ? 'busy' : null, isUnsure: !busy, startedAt: number(r.born), lastActiveAt: at });
      }).filter(isLasting);
    });
  }

  async subagents(session: SessionRecord): Promise<SubagentRecord[]> {
    return reading(newestState(this.#folder), [], (ask) => this.#helpers(ask)).filter((h) => h.lead === session.id).map(({ row: r, parent, at }) => {
      const task = (text(r.agent_path) || text(spawn(r.source).agent_path)).split('/').pop()!.replaceAll('_', ' ');
      return {
        id: text(r.id), sessionId: session.id, parentId: parent === session.id ? null : parent, description: task && task[0]!.toUpperCase() + task.slice(1),
        agentType: text(r.agent_role) || null, model: text(r.model), finished: false, lastTool: null, startedAt: number(r.born), lastActiveAt: at, finishedAt: null,
      };
    });
  }

  /** The newest helpers of all chats, each with the chat at the top of its team. */
  #helpers(ask: Ask): { row: Row; parent: string; lead: string; at: number }[] {
    const all = ask(`select id, source, agent_role, agent_path, model, created_at * 1000 born, updated_at * 1000 at from threads where ${HELPER} and archived = 0 order by updated_at desc limit ${MOST_SESSIONS}`);
    const parentOf = new Map(all.map((r) => [text(r.id), text(spawn(r.source).parent_thread_id)]));
    const leadOf = (id: string): string => { let at = id; for (let i = 0; i < 10 && parentOf.get(at); i++) at = parentOf.get(at)!; return at; };
    return all.flatMap((row) => { const parent = parentOf.get(text(row.id)); return parent ? [{ row, parent, lead: leadOf(text(row.id)), at: number(row.at) }] : []; });
  }

  async talk(): Promise<null> { return null; }
}
