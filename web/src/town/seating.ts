import type { Agent, State } from '../../../shared/types.ts';
import { DESK_ORDER, DESK_SPOTS, DOCK_SPOTS, FRONT_SPOTS, REST_SPOTS, type Spot, WELCOME_SPOT } from './plan.ts';

type Zone = 'desk' | 'rest' | 'dock' | 'welcome';
/** `floor` counts the floors of one project, from 0. */
export interface Seat { floor: number; index: number; zone: Zone; level: Agent['level'] }
export interface Count { desks: number; rest: number; docks: number }

const SPOTS: Readonly<Record<Zone, readonly Spot[]>> = { desk: DESK_SPOTS, rest: REST_SPOTS, dock: DOCK_SPOTS, welcome: [WELCOME_SPOT] };
const zoneOf = (a: Agent): Zone => (a.level === 'bot' ? 'dock' : a.state === 'finished' ? 'rest' : 'desk');
const orderFor = (a: Agent): readonly number[] => {
  const zone = zoneOf(a);
  return zone === 'desk' && a.level !== 'bot' ? DESK_ORDER[a.level] : SPOTS[zone].map((_, i) => i);
};

export function count(agents: readonly Agent[]): Count {
  const of = (zone: Zone): number => agents.filter((a) => zoneOf(a) === zone).length;
  return { desks: of('desk'), rest: of('rest'), docks: of('dock') };
}

/** Gives everyone a place that fits their job, and keeps the one they had whenever it still does. Anyone without room is left out. */
export function seatAll(agents: readonly Agent[], floors: number, before: ReadonlyMap<string, Seat>): Map<string, Seat> {
  const taken = new Set<string>();
  const key = (s: Pick<Seat, 'zone' | 'floor' | 'index'>): string => `${s.zone}.${s.floor}.${s.index}`;
  const kept = new Map<string, Seat>();
  for (const a of agents) {
    const seat = before.get(a.id);
    if (!seat || seat.zone !== zoneOf(a) || seat.level !== a.level || seat.floor >= floors || taken.has(key(seat))) continue;
    kept.set(a.id, seat);
    taken.add(key(seat));
  }
  const free = (a: Agent): Seat | null => {
    const zone = zoneOf(a);
    for (let floor = 0; floor < floors; floor++) for (const index of orderFor(a)) {
      if (!taken.has(key({ zone, floor, index }))) return { zone, floor, index, level: a.level };
    }
    return null;
  };
  return new Map(agents.flatMap((a) => {
    const seat = kept.get(a.id) ?? free(a);
    if (!seat) return [];
    taken.add(key(seat));
    return [[a.id, seat] as const];
  }));
}

/** Someone who needs you stands up in front of the desk, so you notice them from the door. */
export function spotOf(seat: Seat, state: State): Spot {
  return (seat.zone === 'desk' && state === 'needs_you' ? FRONT_SPOTS : SPOTS[seat.zone])[seat.index]!;
}
