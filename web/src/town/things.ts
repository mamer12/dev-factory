import type { Food } from '../foods.ts';
import type { Act } from './cast.ts';
import { CHAIRS, COUNTER, type Point, SOFA, TABLE } from './plan.ts';

/** Something on a floor that you can use yourself. All places are measured from the middle of the house. */
export interface Thing {
  id: string;
  /** What the button says. */
  label: string;
  /** Where your body is while you use it, and which way it looks. */
  at: Point; yaw: number;
  /** Where you stand before and after. */
  from: Point;
  act: Act;
  /** It is over by itself after this. */
  seconds: number;
  /** Not in the lobby. */
  isUpstairs: boolean;
  /** What ends up in your hand. */
  food?: Food;
  /** Where it stands, when that is not where you stand. */
  on?: Point;
}

const COFFEE_SECONDS = 10;
export const SNACK_SECONDS = 13;
const LOUNGE = 8.75;
const seat = (id: string, at: Point, yaw: number, from: Point, isUpstairs = false): Thing => ({ id, label: 'Sit down', at, yaw, from, act: 'sit', seconds: Infinity, isUpstairs });
const table = (x: number, back: boolean): Thing => {
  const z = back ? -0.85 : 0.85;
  return seat(`table.${x}.${back}`, { x: TABLE.x + x, z: TABLE.z + z }, back ? 0 : Math.PI, { x: TABLE.x + x, z: TABLE.z + z * 1.65 }, true);
};
export const THINGS: readonly Thing[] = [
  { id: 'coffee', label: 'Have a coffee', at: { x: COUNTER.x - 1, z: -1.5 }, yaw: -Math.PI / 2 + 0.45, from: { x: COUNTER.x - 1, z: -1.5 }, act: 'drink', seconds: COFFEE_SECONDS, isUpstairs: true, food: 'tea', on: { x: COUNTER.x, z: COUNTER.z + 0.6 } },
  { id: 'snack', label: 'Have a bite', at: { x: COUNTER.x - 1, z: -3.1 }, yaw: -Math.PI / 2 - 0.45, from: { x: COUNTER.x - 1, z: -3.1 }, act: 'eat', seconds: SNACK_SECONDS, isUpstairs: true, food: 'bread', on: { x: COUNTER.x, z: COUNTER.z - 0.95 } },
  seat('sofa.0', { x: SOFA.x, z: 1.8 }, -Math.PI / 2, { x: LOUNGE, z: 1.2 }), seat('sofa.1', { x: SOFA.x, z: 3.4 }, -Math.PI / 2, { x: LOUNGE, z: 4 }),
  ...CHAIRS.map((c, i) => seat(`chair.${i}`, c, Math.PI / 2, { x: c.x - 1.15, z: c.z })),
  table(-0.65, true), table(0.65, true), table(-0.65, false), table(0.65, false),
];

const REACH = 1.9;
const FACING = 0.55;
const TAKEN = 0.55;
/** What is in front of you and free. `people` are the places where someone already is. */
export function thingNear(me: Point, ahead: Point, isLobby: boolean, people: readonly Point[]): Thing | null {
  const far = (t: Thing): number => Math.hypot(t.at.x - me.x, t.at.z - me.z);
  const aim = (t: Thing): Point => t.on ?? t.at;
  const isAhead = (t: Thing): boolean => { const [x, z] = [aim(t).x - me.x, aim(t).z - me.z]; return (x * ahead.x + z * ahead.z) / (Math.hypot(x, z) * Math.hypot(ahead.x, ahead.z) || 1) > FACING; };
  return THINGS.filter((t) => far(t) < REACH && isFree(t, isLobby, people) && isAhead(t)).toSorted((a, b) => far(a) - far(b))[0] ?? null;
}
export const isFree = (t: Thing, isLobby: boolean, people: readonly Point[]): boolean => !(t.isUpstairs && isLobby) && !people.some((p) => Math.hypot(p.x - t.at.x, p.z - t.at.z) < TAKEN);
