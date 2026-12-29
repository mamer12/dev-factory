import { expect, test } from 'vitest';
import { HOUSE, planTown, solids, streetOf } from '../web/src/town/plan.ts';
import { Prowl } from '../web/src/town/prowl.ts';
import { dice } from '../web/src/town/random.ts';
import { pushOut } from '../web/src/town/walk.ts';

const shop = planTown(streetOf([{ id: 'shop', name: 'Shop', desks: 2, rest: 1 }])).houses.find((h) => h.id === 'shop')!;
const boxes = solids(shop, 0);
const FRAME = 1 / 60;

test('a cat walks about for minutes without going through a desk or a wall, and without a jerk', () => {
  for (const seed of [1, 2, 3, 4]) {
    const cat = new Prowl(boxes, dice(seed));
    let walked = 0;
    let slips = 0;
    for (let t = 0; t < 180; t += FRAME) {
      const before = { ...cat.at };
      cat.update(FRAME, null);
      const step = Math.hypot(cat.at.x - before.x, cat.at.z - before.z);
      walked += step;
      if (step > 0.06) slips += 1;
      const free = pushOut(cat.at, boxes, 0.15);
      expect(Math.hypot(free.x - cat.at.x, free.z - cat.at.z)).toBeLessThan(0.1);
      expect(Math.abs(cat.at.x)).toBeLessThan(HOUSE.w / 2);
    }
    expect(walked).toBeGreaterThan(5);
    expect(slips).toBe(0);
  }
});

test('a cat that likes you comes along when you walk away, and sits down beside you', () => {
  const met = [1, 2, 3, 4, 5, 6].map((seed) => {
    const cat = new Prowl([], dice(seed));
    const you = { x: cat.at.x + 2, z: cat.at.z };
    for (let t = 0; t < 3; t += FRAME) cat.update(FRAME, you);
    if (!cat.isFollowing) return null;
    const next = { x: you.x + 4, z: you.z };
    for (let t = 0; t < 12; t += FRAME) cat.update(FRAME, next);
    return { away: Math.hypot(next.x - cat.at.x, next.z - cat.at.z), mood: cat.mood };
  }).filter((m) => m !== null);
  expect(met.length).toBeGreaterThan(0);
  for (const { away, mood } of met) { expect(away).toBeLessThan(1.6); expect(mood).toBe('sit'); }
});
