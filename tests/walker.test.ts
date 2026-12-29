import { PerspectiveCamera } from 'three';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HOUSE, planTown, streetOf, toWorld } from '../web/src/town/plan.ts';
import { Walker } from '../web/src/town/walker.ts';

const plan = planTown(streetOf([{ id: 'shop', name: 'Shop', desks: 2, rest: 1 }]));
const shop = plan.houses.find((h) => h.id === 'shop')!;
const FRAME = 1 / 60;

beforeEach(() => { vi.stubGlobal('addEventListener', () => {}); });
afterEach(() => { vi.unstubAllGlobals(); });

function walkerAt(x: number, z: number): { walker: Walker; run: (seconds: number, still?: boolean) => void } {
  const walker = new Walker({ addEventListener: () => {} } as unknown as HTMLElement, { ...toWorld(shop, { x, z }), yaw: 0 });
  const camera = new PerspectiveCamera();
  return { walker, run: (seconds, still = false) => { for (let t = 0; t < seconds; t += FRAME) walker.update(FRAME, plan, camera, still); } };
}

test('arrives, and only then does what it came for', () => {
  const { walker, run } = walkerAt(0, HOUSE.d / 2 + 6);
  const arrived = vi.fn();
  walker.go([toWorld(shop, { x: 3, z: HOUSE.d / 2 + 6 })], arrived);
  run(0.3);
  expect(arrived).not.toHaveBeenCalled();
  run(4);
  expect(arrived).toHaveBeenCalledOnce();
});

test('gives up at a wall that was not there before, and then nothing happens', () => {
  const { walker, run } = walkerAt(-HOUSE.w / 2 - 1.5, 0);
  const arrived = vi.fn();
  walker.go([toWorld(shop, { x: 0, z: 0 })], arrived);
  run(6);
  expect(walker.goal).toBeNull();
  expect(arrived).not.toHaveBeenCalled();
});

test('does not turn the view by itself for someone who asked for less motion', () => {
  const { walker, run } = walkerAt(0, HOUSE.d / 2 + 6);
  walker.isCalm = true;
  walker.go([toWorld(shop, { x: 5, z: HOUSE.d / 2 + 6 })]);
  run(1, true);
  expect(walker.yaw).toBe(0);
});

test('jumps once, comes back down, and cannot jump in the air', () => {
  const { walker, run } = walkerAt(0, HOUSE.d / 2 + 6);
  walker.jump();
  run(0.3);
  const high = walker.air;
  expect(high).toBeGreaterThan(0.4);
  walker.jump();
  run(1);
  expect(walker.air).toBe(0);
  expect(walker.moving).toBe(false);
});
