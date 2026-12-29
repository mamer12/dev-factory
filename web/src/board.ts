import type { Agent } from '../../shared/types.ts';
import { isActive } from './active.ts';

export interface Column { id: 'needs' | 'doing' | 'done'; name: string; agents: Agent[] }

/** The whiteboard of a project: what each person is on right now, from what they really do. Bots are part of the work of whoever called them. */
export function columns(agents: readonly Agent[]): Column[] {
  const people = agents.filter((a) => a.rank !== 'helper').toSorted((a, b) => b.lastActiveAt - a.lastActiveAt);
  return [
    { id: 'needs', name: 'Needs you', agents: people.filter((a) => a.state === 'needs_you') },
    { id: 'doing', name: 'Doing', agents: people.filter(isActive) },
    { id: 'done', name: 'Done', agents: people.filter((a) => a.state === 'finished' || a.state === 'quiet') },
  ];
}
