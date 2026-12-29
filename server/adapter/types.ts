import type { ToolId } from '../../shared/tools.ts';
import type { Talk } from './talk.ts';

/** Format-neutral records. The rest of the app only knows these, never Claude Code's own files. */

export interface SessionRecord {
  id: string;
  cwd: string;
  title: string;
  /** Short summary the app wrote after the last turn. */
  summary: string;
  needsAnswer: boolean;
  model: string;
  /** null = no running process holds this session. */
  live: 'busy' | 'idle' | null;
  /** It went silent, and its records do not say whether the job is done. Then nobody may call it finished. */
  isUnsure?: boolean;
  /** A program other than this app holds it, so writing to it from here would mix two conversations. */
  elsewhere: boolean;
  lastTool: string | null;
  lastActiveAt: number;
  startedAt: number;
  memoryTokens: number | null;
  /** The company whose model it is, when the tool can use several. */
  company?: string;
  /** The other AI tool this ran in. Left out for Claude Code. */
  tool?: ToolId;
}

export interface SubagentRecord {
  id: string;
  sessionId: string;
  parentId: string | null;
  description: string;
  agentType: string | null;
  model: string;
  /** Only when the records say so. */
  finished: boolean;
  lastTool: string | null;
  startedAt: number;
  lastActiveAt: number;
  finishedAt: number | null;
}

export interface ProjectRecord {
  cwd: string;
  lastActiveAt: number;
  sessionCount: number;
}

export interface AgentSource {
  /** Every project folder that ever had a session. */
  projects(): Promise<ProjectRecord[]>;
  /** Sessions active since `since` (ms), plus every session with a running process. */
  sessions(since: number): Promise<SessionRecord[]>;
  subagents(session: SessionRecord): Promise<SubagentRecord[]>;
  /** What was said in a session seen before. `version` changes whenever something is added. */
  talk(sessionId: string): Promise<(Talk & { version: number }) | null>;
}
