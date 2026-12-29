import { type Box, HOUSE, type House, isInside, LIFT, type Point, solids, toLocal, type TownPlan, worldBox } from './plan.ts';
import { northOf } from './land.ts';

export const BODY = 0.3;
const LONGEST_STEP = 0.2;

export interface Place extends Point { house: string | null; floor: number }

/** The nearest point to `p` that is a body's width away from every box. */
export function pushOut(p: Point, boxes: readonly Box[], body = BODY): Point {
  return boxes.reduce((at, b) => {
    const nx = Math.min(b.x1, Math.max(b.x0, at.x));
    const nz = Math.min(b.z1, Math.max(b.z0, at.z));
    const dx = at.x - nx;
    const dz = at.z - nz;
    const far = Math.hypot(dx, dz);
    if (far >= body) return at;
    if (far > 1e-6) return { x: nx + (dx / far) * body, z: nz + (dz / far) * body };
    // The centre is inside the box: leave by the closest side.
    const sides = [[at.x - b.x0, { x: b.x0 - body, z: at.z }], [b.x1 - at.x, { x: b.x1 + body, z: at.z }], [at.z - b.z0, { x: at.x, z: b.z0 - body }], [b.z1 - at.z, { x: at.x, z: b.z1 + body }]] as const;
    return sides.reduce((best, s) => (s[0] < best[0] ? s : best))[1];
  }, p);
}

/** Walks on, sliding along walls and furniture. Long steps are cut up so nobody jumps through a wall. */
export function step(town: TownPlan, from: Place, move: Point): Place {
  const parts = Math.max(1, Math.ceil(Math.hypot(move.x, move.z) / LONGEST_STEP));
  const near = town.houses.filter((h) => Math.abs(h.x - from.x) < HOUSE.w && Math.abs(h.z - from.z) < HOUSE.d);
  const boxes = near.flatMap((h) => solids(h, h.id === from.house ? from.floor : 0).map((b) => worldBox(h, b))).concat(from.floor > 0 ? [] : town.stands);
  let at: Point = from;
  for (let i = 0; i < parts; i++) {
    const next = pushOut(pushOut({ x: at.x + move.x / parts, z: at.z + move.z / parts }, boxes), boxes);
    at = { x: Math.min(town.x1, Math.max(town.x0, next.x)), z: Math.min(town.z1, Math.max(northOf(town), next.z)) };
  }
  const house = near.find((h) => isInside(h, at)) ?? null;
  return { ...at, house: house?.id ?? null, floor: house && house.id === from.house ? from.floor : 0 };
}

export function atLift(house: House | undefined, at: Place): boolean {
  if (!house || house.storeys.length < 2 || at.house !== house.id) return false;
  const p = toLocal(house, at);
  return Math.hypot(p.x - LIFT.x, p.z - LIFT.z) < LIFT.size / 2 + 1.3;
}
/** Where you stand when you step out of the lift. */
export const LIFT_EXIT: Point & { yaw: number } = { x: LIFT.x - 0.4, z: LIFT.z + LIFT.size / 2 + 0.9, yaw: -1.32 };
