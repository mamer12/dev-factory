import { expect, test } from 'vitest';
import { wayTo } from '../web/src/town/path.ts';
import { DESKS, HOUSE, planTown, streetOf, toLocal, toWorld } from '../web/src/town/plan.ts';
import { isFree, THINGS, thingNear } from '../web/src/town/things.ts';
import { type Place, step } from '../web/src/town/walk.ts';

const plan = planTown(streetOf([{ id: 'shop', name: 'Shop', desks: 2, rest: 1 }, { id: 'bakery', name: 'Bakery', desks: 2, rest: 1 }]));
const shop = plan.houses.find((h) => h.id === 'shop')!;

/** Walks the way with the same rules as a person, and says where it ended. */
function walk(from: Place, way: readonly { x: number; z: number }[]): Place {
  return way.reduce<Place>((at, to) => {
    let now = at;
    for (let i = 0; i < 2000 && Math.hypot(to.x - now.x, to.z - now.z) > 0.05; i++) {
      const far = Math.hypot(to.x - now.x, to.z - now.z);
      const go = Math.min(0.1, far) / far;
      now = step(plan, now, { x: (to.x - now.x) * go, z: (to.z - now.z) * go });
    }
    return now;
  }, from);
}

test('finds the way from the street through the front door, around the furniture', () => {
  const start: Place = { ...toWorld(shop, { x: 9, z: HOUSE.d / 2 + 5 }), house: null, floor: 0 };
  const goal = toWorld(shop, { x: 0, z: 0 });
  const way = wayTo(plan, start, goal);
  expect(way.length).toBeGreaterThan(1);
  const end = walk(start, way);
  expect(Math.hypot(end.x - goal.x, end.z - goal.z)).toBeLessThan(0.6);
  expect(end.house).toBe('shop');
});

test('clicking a desk ends next to it, and the way out of one building leads into the next', () => {
  const inside: Place = { ...toWorld(shop, { x: 0, z: 0 }), house: 'shop', floor: 0 };
  const desk = DESKS[0]!;
  const end = walk(inside, wayTo(plan, inside, toWorld(shop, desk)));
  const p = toLocal(shop, end);
  expect(Math.hypot(p.x - desk.x, p.z - desk.z)).toBeLessThan(2);
  const bakery = plan.houses.find((h) => h.id === 'bakery')!;
  expect(walk(inside, wayTo(plan, inside, toWorld(bakery, { x: 0, z: 0 }))).house).toBe('bakery');
});

test('upstairs you stay upstairs, and nowhere to go is no way at all', () => {
  const up: Place = { ...toWorld(shop, { x: 0, z: 0 }), house: 'shop', floor: 1 };
  for (const p of wayTo(plan, up, toWorld(shop, { x: 0, z: HOUSE.d }))) expect(Math.abs(toLocal(shop, p).z)).toBeLessThan(HOUSE.d / 2);
  expect(wayTo(plan, up, { x: shop.x + 5000, z: shop.z })).toEqual([]);
});

test('you can walk to every seat and to the coffee, unless someone is there already', () => {
  const inside: Place = { ...toWorld(shop, { x: 0, z: 0 }), house: 'shop', floor: 0 };
  for (const t of THINGS) {
    const end = toLocal(shop, walk(inside, wayTo(plan, inside, toWorld(shop, t.from))));
    expect([t.id, Math.hypot(end.x - t.from.x, end.z - t.from.z) < 0.2]).toEqual([t.id, true]);
    const ahead = t.id === 'coffee' ? { x: 1, z: 0 } : { x: t.at.x - end.x, z: t.at.z - end.z };
    expect(thingNear(end, ahead, false, [])?.id).toBe(t.id);
    expect(thingNear(end, { x: -ahead.x, z: -ahead.z }, false, [])?.id).not.toBe(t.id);
    expect(isFree(t, false, [t.at])).toBe(false);
  }
  expect(THINGS.filter((t) => isFree(t, true, [])).every((t) => t.label === 'Sit down')).toBe(true);
});
