import { toolName, type ToolId } from '../../shared/tools.ts';
import type { AgentSource, ProjectRecord, SessionRecord, SubagentRecord } from './types.ts';

/** OpenCode's own way of numbering its chats. */
export const isOpenCode = (sessionId: string): boolean => /^ses_\w{10,60}$/.test(sessionId);

/** An older answer than this would show people at work who left long ago. */
const KEEP_MS = 60_000;

/** All your AI tools as one. Only the ones you switched on are read, and one that cannot be read never hides the others. */
export class ManySources implements AgentSource {
  readonly #sources: Readonly<Record<ToolId, AgentSource>>;
  readonly #isOn: (tool: ToolId) => boolean;
  readonly #told = new Set<string>();
  /** The last answer of each question. A tool that is busy writing for a moment does not empty the office. */
  readonly #before = new Map<string, { at: number; found: unknown[] }>();

  constructor(sources: Readonly<Record<ToolId, AgentSource>>, isOn: (tool: ToolId) => boolean) { this.#sources = sources; this.#isOn = isOn; }

  async projects(): Promise<ProjectRecord[]> {
    const all = new Map<string, ProjectRecord>();
    for (const p of (await this.#each('projects', (s) => s.projects())).flatMap((r) => r.found)) {
      const before = all.get(p.cwd);
      all.set(p.cwd, before ? { cwd: p.cwd, lastActiveAt: Math.max(before.lastActiveAt, p.lastActiveAt), sessionCount: before.sessionCount + p.sessionCount } : p);
    }
    return [...all.values()];
  }

  async sessions(since: number): Promise<SessionRecord[]> {
    return (await this.#each('sessions', (s) => s.sessions(since))).flatMap(({ tool, found }) => (tool === 'claude-code' ? found : found.map((s) => ({ ...s, tool }))));
  }

  async subagents(session: SessionRecord): Promise<SubagentRecord[]> {
    const tool = session.tool ?? 'claude-code';
    return tool === 'claude-code' ? this.#sources[tool].subagents(session) : this.#safely(tool, session.id, (s) => s.subagents(session));
  }

  talk(sessionId: string): ReturnType<AgentSource['talk']> { return this.#sources[isOpenCode(sessionId) ? 'opencode' : 'claude-code'].talk(sessionId); }

  #each<T>(what: string, read: (source: AgentSource) => Promise<T[]>): Promise<{ tool: ToolId; found: T[] }[]> {
    const on = (Object.keys(this.#sources) as ToolId[]).filter(this.#isOn);
    return Promise.all(on.map(async (tool) => ({ tool, found: tool === 'claude-code' ? await read(this.#sources[tool]) : await this.#safely(tool, what, read) })));
  }

  async #safely<T>(tool: ToolId, what: string, read: (source: AgentSource) => Promise<T[]>): Promise<T[]> {
    const key = `${tool}.${what}`;
    try {
      const found = await read(this.#sources[tool]);
      this.#before.set(key, { at: Date.now(), found });
      return found;
    } catch (error) {
      if (!this.#told.has(tool)) console.error(`The records of ${toolName(tool)} could not be read:`, error instanceof Error ? error.message : error);
      this.#told.add(tool);
      const before = this.#before.get(key);
      return before && Date.now() - before.at < KEEP_MS ? before.found as T[] : [];
    }
  }
}
