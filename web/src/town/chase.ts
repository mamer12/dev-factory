import { CEILING_LOW, DOOR, HOUSE, isInside, STOREY, toLocal, type TownPlan, WALL_THICK, wallsOf, worldBox } from './plan.ts';
import { groundAt } from './land.ts';
import type { Place } from './walk.ts';

export interface Spot3 { x: number; y: number; z: number }
const STEP = 0.08;
/** The camera keeps this far away from walls, ceilings and the ground. */
const ROOM = 0.2;

/** How far a camera can go from `from` towards `to` before a wall, a ceiling or the ground is in the way: 0 to 1. `base` is the height of the ground floor. */
export function openWay(plan: TownPlan, at: Place, from: Spot3, to: Spot3, base: number): number {
  const near = plan.houses.filter((h) => Math.abs(h.x - from.x) < HOUSE.w && Math.abs(h.z - from.z) < HOUSE.d);
  const walls = near.map((h) => {
    const floor = h.id === at.house ? at.floor : 0;
    return { house: h, floor: base + floor * STOREY, boxes: wallsOf(h, floor).map((b) => worldBox(h, b)) };
  });
  const isShut = (p: Spot3): boolean => p.y < (at.house === null && plan.garden ? groundAt(plan, p) : 0) + ROOM || walls.some(({ house, floor, boxes }) => {
    if (p.y > base + house.storeys.length * STOREY + ROOM) return false;
    if (isInside(house, p) && (p.y > floor + CEILING_LOW - ROOM || p.y < floor + ROOM)) return true;
    const { x, z } = toLocal(house, p);
    // The front door ends well below the ceiling.
    if (p.y < base + STOREY && p.y > base + DOOR.h - ROOM && Math.abs(x) < DOOR.w / 2 + ROOM && Math.abs(z - HOUSE.d / 2 + WALL_THICK / 2) < WALL_THICK / 2 + ROOM) return true;
    return boxes.some((b) => p.x > b.x0 - ROOM && p.x < b.x1 + ROOM && p.z > b.z0 - ROOM && p.z < b.z1 + ROOM);
  });
  const far = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  const steps = Math.max(1, Math.ceil(far / STEP));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (isShut({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t })) return (i - 1) / steps;
  }
  return 1;
}
