import type { Agent } from '../../shared/types.ts';

/** At work right now, or waiting for a helper who is. */
export const isActive = (a: Agent): boolean => a.state === 'working' || a.state === 'waiting_helper';
/** A session is what you see as one chat. Its helpers are the people it gave work to. */
export const activeSessions = (agents: readonly Agent[]): number => agents.filter((a) => a.rank === 'lead' && isActive(a)).length;
export const activeHelpers = (agents: readonly Agent[]): number => agents.filter((a) => a.rank !== 'lead' && isActive(a)).length;

const some = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
/** "2 sessions, 5 helpers" */
export function activeText(agents: readonly Agent[]): string {
  const helpers = activeHelpers(agents);
  return `${some(activeSessions(agents), 'session', 'sessions')}${helpers ? `, ${some(helpers, 'helper', 'helpers')}` : ''}`;
}
