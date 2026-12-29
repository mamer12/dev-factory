import type { Agent, Department, Parcel, Routine, Snapshot } from '../../shared/types.ts';

export interface Today {
  finished: Parcel[];
  started: { agent: Agent; department: Department }[];
  /** Routines whose last turn did not go as planned, with the reason. */
  slipped: { id: string; title: string; why: string }[];
}

const midnight = (now: number): number => new Date(now).setHours(0, 0, 0, 0);

/** What this day has brought so far. Helpers are part of the work of the one who called them. */
export function today({ departments, parcels }: Snapshot, routines: readonly Routine[], now = Date.now()): Today {
  const since = midnight(now);
  return {
    finished: parcels.filter((p) => p.at >= since).toSorted((a, b) => b.at - a.at),
    started: departments.flatMap((department) => department.agents.map((agent) => ({ agent, department })))
      .filter(({ agent }) => agent.rank === 'lead' && agent.startedAt >= since).toSorted((a, b) => b.agent.startedAt - a.agent.startedAt),
    slipped: routines.flatMap(({ id, title, last }) => (last && last.at >= since && last.note ? [{ id, title, why: last.note }] : [])),
  };
}
