import type { Agent, Department, Snapshot, State } from '../../shared/types.ts';

export const HOURS = 12;
const WINDOW_MS = HOURS * 3_600_000;
/** So a job of a minute can still be seen. */
const THINNEST = 1.2;

export interface Row { agent: Agent; department: Department; /** Percent of the last hours, from the first to the last sign of life. */ bar: { left: number; wide: number } }
export interface Lane { state: State; title: string; rows: Row[] }

const LANES: readonly { state: State; title: string }[] = [
  { state: 'needs_you', title: 'Needs you' }, { state: 'working', title: 'At work' }, { state: 'waiting_helper', title: 'Waiting for a helper' },
  { state: 'finished', title: 'Finished' }, { state: 'quiet', title: 'Quiet' },
];

export function barOf({ startedAt, lastActiveAt }: Pick<Agent, 'startedAt' | 'lastActiveAt'>, now: number): Row['bar'] {
  const at = (t: number): number => Math.min(100, Math.max(0, ((t - now + WINDOW_MS) / WINDOW_MS) * 100));
  const [from, to] = [at(startedAt), at(lastActiveAt)];
  const wide = Math.max(THINNEST, to - from);
  return { left: Math.min(from, 100 - wide), wide };
}

/** Everyone who did something lately, sorted by what they need and not by project. Who waits longest for you comes first. */
export function lanes({ departments }: Pick<Snapshot, 'departments'>, now = Date.now()): Lane[] {
  const rows = departments.flatMap((department) => department.agents.map((agent): Row => ({ agent, department, bar: barOf(agent, now) })));
  const isRecent = ({ agent }: Row): boolean => agent.state === 'needs_you' || agent.lastActiveAt > now - WINDOW_MS;
  return LANES.map(({ state, title }) => ({
    state, title,
    rows: rows.filter((r) => r.agent.state === state && isRecent(r)).toSorted((a, b) => (state === 'needs_you' ? 1 : -1) * (a.agent.lastActiveAt - b.agent.lastActiveAt)),
  })).filter((lane) => lane.rows.length > 0);
}
