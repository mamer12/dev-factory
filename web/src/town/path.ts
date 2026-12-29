import { northOf } from './land.ts';
import { type Box, HOUSE, type Point, solids, type TownPlan, worldBox } from './plan.ts';
import { BODY, type Place } from './walk.ts';

const CELL = 0.3;
/** A little wider than a body, so nobody scrapes along the furniture. */
const CLEAR = BODY + 0.06;
/** How far around the two ends a way may lead. */
const AROUND = 26;
const NEAREST = 12;
const MOST_CELLS = 700_000;

/** The smallest first. */
class Heap {
  readonly #items: number[] = [];
  readonly #cost: number[] = [];
  get size(): number { return this.#items.length; }
  push(item: number, cost: number): void {
    let i = this.#items.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.#cost[up]! <= cost) break;
      this.#items[i] = this.#items[up]!; this.#cost[i] = this.#cost[up]!;
      i = up;
    }
    this.#items[i] = item; this.#cost[i] = cost;
  }
  pop(): number {
    const top = this.#items[0]!;
    const item = this.#items.pop()!;
    const cost = this.#cost.pop()!;
    const n = this.#items.length;
    if (n === 0) return top;
    let i = 0;
    for (;;) {
      let next = i * 2 + 1;
      if (next >= n) break;
      if (next + 1 < n && this.#cost[next + 1]! < this.#cost[next]!) next++;
      if (this.#cost[next]! >= cost) break;
      this.#items[i] = this.#items[next]!; this.#cost[i] = this.#cost[next]!;
      i = next;
    }
    this.#items[i] = item; this.#cost[i] = cost;
    return top;
  }
}

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** A way on foot from one spot to another: around walls and furniture, through doors. Empty when there is none. */
export function wayTo(town: TownPlan, from: Place, to: Point): Point[] {
  const upstairs = from.floor > 0 ? town.houses.find((h) => h.id === from.house) : undefined;
  const area: Box = upstairs
    ? { x0: upstairs.x - HOUSE.w / 2, x1: upstairs.x + HOUSE.w / 2, z0: upstairs.z - HOUSE.d / 2, z1: upstairs.z + HOUSE.d / 2 }
    : { x0: Math.max(town.x0, Math.min(from.x, to.x) - AROUND), x1: Math.min(town.x1, Math.max(from.x, to.x) + AROUND), z0: Math.max(northOf(town), Math.min(from.z, to.z) - AROUND), z1: Math.min(town.z1, Math.max(from.z, to.z) + AROUND) };
  const wide = Math.ceil((area.x1 - area.x0) / CELL) + 1;
  const deep = Math.ceil((area.z1 - area.z0) / CELL) + 1;
  if (!(wide > 0 && deep > 0 && wide * deep <= MOST_CELLS)) return [];

  const shut = new Uint8Array(wide * deep);
  const col = (x: number): number => Math.round((x - area.x0) / CELL);
  const row = (z: number): number => Math.round((z - area.z0) / CELL);
  const spot = (cell: number): Point => ({ x: area.x0 + (cell % wide) * CELL, z: area.z0 + Math.floor(cell / wide) * CELL });
  const close = (b: Box): void => {
    for (let r = Math.max(0, Math.ceil((b.z0 - CLEAR - area.z0) / CELL)); r <= Math.min(deep - 1, Math.floor((b.z1 + CLEAR - area.z0) / CELL)); r++) {
      for (let c = Math.max(0, Math.ceil((b.x0 - CLEAR - area.x0) / CELL)); c <= Math.min(wide - 1, Math.floor((b.x1 + CLEAR - area.x0) / CELL)); c++) shut[r * wide + c] = 1;
    }
  };
  for (const house of upstairs ? [upstairs] : town.houses) {
    if (house.x + HOUSE.w < area.x0 || house.x - HOUSE.w > area.x1 || house.z + HOUSE.d < area.z0 || house.z - HOUSE.d > area.z1) continue;
    for (const solid of solids(house, house.id === from.house ? from.floor : 0)) close(worldBox(house, solid));
  }
  if (!upstairs) town.stands.forEach(close);
  const isOpen = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < wide && r < deep && shut[r * wide + c] === 0;
  /** The closest free spot: people click on desks, and stand close to walls. */
  const openNear = (p: Point): number => {
    const [c, r] = [col(p.x), row(p.z)];
    for (let ring = 0; ring <= NEAREST; ring++) {
      let best = -1;
      let far = Infinity;
      for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring || !isOpen(c + dc, r + dr) || Math.hypot(dc, dr) >= far) continue;
        far = Math.hypot(dc, dr);
        best = (r + dr) * wide + c + dc;
      }
      if (best >= 0) return best;
    }
    return -1;
  };
  const start = openNear(from);
  const goal = openNear(to);
  if (start < 0 || goal < 0) return [];

  const cost = new Float32Array(wide * deep).fill(Infinity);
  const cameFrom = new Int32Array(wide * deep).fill(-1);
  const left = (cell: number): number => { const dx = Math.abs((cell % wide) - (goal % wide)); const dz = Math.abs(Math.floor(cell / wide) - Math.floor(goal / wide)); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  const heap = new Heap();
  cost[start] = 0;
  heap.push(start, left(start));
  while (heap.size > 0) {
    const cell = heap.pop();
    if (cell === goal) break;
    const [c, r] = [cell % wide, Math.floor(cell / wide)];
    for (const [dc, dr] of STEPS) {
      if (!isOpen(c + dc, r + dr) || (dc !== 0 && dr !== 0 && !(isOpen(c + dc, r) && isOpen(c, r + dr)))) continue;
      const next = (r + dr) * wide + c + dc;
      const far = cost[cell]! + (dc !== 0 && dr !== 0 ? 1.414 : 1);
      if (far >= cost[next]! - 1e-4) continue;
      cost[next] = far;
      cameFrom[next] = cell;
      heap.push(next, far + left(next));
    }
  }
  if (goal !== start && cameFrom[goal] === -1) return [];

  const cells: number[] = [];
  for (let at = goal; at !== -1 && at !== start; at = cameFrom[at]!) cells.push(at);
  const isStraight = (a: Point, b: Point): boolean => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL / 2));
    for (let i = 1; i < n; i++) if (!isOpen(col(a.x + ((b.x - a.x) * i) / n), row(a.z + ((b.z - a.z) * i) / n))) return false;
    return true;
  };
  // Corners are cut wherever the straight line is free, so it looks like walking and not like a grid.
  const all = [spot(start), ...cells.toReversed().map(spot)];
  const way: Point[] = [];
  for (let i = 0; i < all.length - 1;) {
    let next = i + 1;
    for (let j = all.length - 1; j > next; j--) if (isStraight(all[i]!, all[j]!)) { next = j; break; }
    way.push(all[next]!);
    i = next;
  }
  const end = way.at(-1);
  const isExact = isOpen(col(to.x), row(to.z));
  return end && isExact ? [...way.slice(0, -1), { x: to.x, z: to.z }] : way.length || !isExact ? way : [{ x: to.x, z: to.z }];
}
