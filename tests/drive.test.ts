import { PerspectiveCamera } from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { BIKE, CAR, Drive, type Model } from '../web/src/town/drive.ts';
import { Garage } from '../web/src/town/garage.ts';
import { wear } from '../web/src/town/looks.ts';
import { buildStreets } from '../web/src/town/outside.ts';
import { HOUSE, isInside, planTown, type Point, streetOf } from '../web/src/town/plan.ts';
import { Walker } from '../web/src/town/walker.ts';
import { paperDocument } from './paper.ts';

const plan = planTown(streetOf([{ id: 'shop', name: 'Shop', desks: 2, rest: 1 }, { id: 'bakery', name: 'Bakery', desks: 2, rest: 1 }]));
const FRAME = 1 / 60;
const far = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);
function run(drive: Drive, from: Point, seconds: number, throttle: number, look: number): Point {
  let at = from;
  for (let t = 0; t < seconds; t += FRAME) at = drive.update(FRAME, throttle, look, at, plan);
  return at;
}

beforeEach(() => { vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('document', paperDocument()); });
afterEach(() => { vi.unstubAllGlobals(); });

test.each([BIKE, CAR])('a $id gathers speed, never goes faster than it can, and rolls out', (model: Model) => {
  const drive = new Drive(model, Math.PI / 2);
  const at = run(drive, { x: -40, z: 0 }, 0.3, 1, Math.PI / 2);
  expect(drive.speed).toBeLessThan(model.top / 2);
  const on = run(drive, at, 3, 1, Math.PI / 2);
  expect(drive.speed).toBeCloseTo(model.top, 1);
  run(drive, on, 6, 0, Math.PI / 2);
  expect(drive.speed).toBe(0);
});

test('standing still, looking around does not turn what you sit on', () => {
  const drive = new Drive(BIKE, 0);
  run(drive, { x: 0, z: 0 }, 1, 0, 2);
  expect(drive.heading).toBe(0);
});

test.each([BIKE, CAR])('a $id drives to where you clicked, even behind it, and stops there', (model: Model) => {
  const drive = new Drive(model, Math.PI / 2);
  drive.aim = { x: -30, z: 1 };
  const at = run(drive, { x: 10, z: 0 }, 20, 0, 0);
  expect(drive.aim).toBeNull();
  expect(far(at, { x: -30, z: 1 })).toBeLessThan(4.5);
  expect(drive.speed).toBe(0);
});

test('nobody rides into a house, not even through its open door', () => {
  for (const h of plan.houses) for (const model of [BIKE, CAR]) {
    const drive = new Drive(model, h.facing === 1 ? Math.PI : 0);
    let at: Point = { x: h.x, z: h.z + h.facing * (HOUSE.d / 2 + 8) };
    for (let t = 0; t < 4; t += FRAME) { at = drive.update(FRAME, 1, drive.heading, at, plan); expect(isInside(h, at)).toBe(false); }
  }
});

test.each(['cartoon', 'story'] as const)('nobody rides through the trees, lamps and benches of the %s town', (style) => {
  wear(style, 'day');
  const { posts } = buildStreets(plan);
  expect(posts.length).toBeGreaterThan(20);
  const solid = { ...plan, stands: [...plan.stands, ...posts] };
  for (const model of [BIKE, CAR]) for (const b of posts.filter((q) => q.x0 > plan.x0 + 5 && q.x1 < plan.x1 - 5 && Math.abs(q.z0) < 8)) {
    const drive = new Drive(model, Math.PI / 2);
    let at: Point = { x: b.x0 - 4, z: (b.z0 + b.z1) / 2 };
    for (let t = 0; t < 2; t += FRAME) {
      at = drive.update(FRAME, 1, Math.PI / 2, at, solid);
      expect(at.x > b.x0 && at.x < b.x1 && at.z > b.z0 && at.z < b.z1).toBe(false);
    }
  }
});

test('you get on, ride away, and get off beside it', () => {
  wear('story', 'day');
  const garage = new Garage(plan, () => 0);
  const walker = new Walker({ addEventListener: () => {} } as unknown as HTMLElement, { x: -5.6, z: 4.5, yaw: -2 });
  const near = garage.near(walker.at, { x: -0.8, z: -0.6 })!;
  expect(near.label).toBe('Ride the bike');
  garage.mount(near.id, walker);
  const from = walker.at;
  walker.drive!.aim = { x: -30, z: 2 };
  for (let t = 0; t < 8; t += FRAME) { walker.update(FRAME, plan, new PerspectiveCamera(), false); garage.update(FRAME, walker); }
  expect(far(walker.at, from)).toBeGreaterThan(15);
  const on = walker.at;
  garage.leave(walker, plan);
  expect([garage.riding, walker.drive]).toEqual([false, null]);
  expect(far(walker.at, on)).toBeGreaterThan(0.5);
  expect(garage.near(walker.at, { x: 0, z: 0 })?.label).toBe('Ride the bike');
});

test('someone who is sent elsewhere is not on the bike any more', () => {
  wear('cartoon', 'day');
  const garage = new Garage(plan, () => 0);
  const walker = new Walker({ addEventListener: () => {} } as unknown as HTMLElement, { x: 0, z: 0, yaw: 0 });
  garage.mount('ride.0', walker);
  walker.put({ x: 5, z: 5, house: null, floor: 0 }, 0);
  expect(garage.update(FRAME, walker)).toBeNull();
  expect(garage.riding).toBe(false);
});
