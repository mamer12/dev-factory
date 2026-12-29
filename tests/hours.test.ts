import { expect, test } from 'vitest';
import { openWay } from '../web/src/town/chase.ts';
import { timeAt, timeNow } from '../web/src/town/hours.ts';
import { HOUSE, planTown, streetOf, toWorld } from '../web/src/town/plan.ts';
import { BODIES, CHARACTERS } from '../web/src/town/wardrobe.ts';

test('the day has a morning, an evening and a night, unless someone chose one', () => {
  expect([3, 6, 7, 12, 16, 17, 18, 19, 23].map(timeAt)).toEqual(['night', 'evening', 'day', 'day', 'day', 'evening', 'evening', 'night', 'night']);
  expect(timeNow('night', new Date(2026, 11, 23, 12))).toBe('night');
  expect(timeNow('clock', new Date(2026, 11, 23, 12))).toBe('day');
});

test('every character is listed once', () => {
  expect(new Set(BODIES).size).toBe(CHARACTERS);
  expect(CHARACTERS).toBe(25);
});

test('the camera behind you stops at walls, ceilings and the ground', () => {
  const plan = planTown(streetOf([{ id: 'shop', name: 'Shop', desks: 2, rest: 1 }]));
  const house = plan.houses[0]!;
  const from = (x: number, z: number, y = 1.6) => ({ ...toWorld(house, { x, z }), y });
  const inside = { ...toWorld(house, { x: 0, z: 0 }), house: 'shop', floor: 0 };
  expect(openWay(plan, inside, from(0, 0), from(0, 2.5), 0)).toBe(1);
  // Straight through the back wall, two metres away.
  const back = -HOUSE.d / 2;
  const stopped = openWay(plan, inside, from(-2, back + 2), from(-2, back - 2), 0);
  expect(stopped).toBeGreaterThan(0.2);
  expect(stopped).toBeLessThan(0.5);
  // Up through the ceiling, and down into the street.
  expect(openWay(plan, inside, from(0, 0), from(0, 0, 5), 0)).toBeLessThan(0.5);
  expect(openWay(plan, { x: 0, z: 0, house: null, floor: 0 }, { x: 0, y: 1.6, z: 0 }, { x: 0, y: -1, z: 0 }, 0)).toBeLessThan(0.6);
  // Out through the open door.
  const door = HOUSE.d / 2;
  expect(openWay(plan, inside, from(0, door - 1.5), from(0, door + 1.5), 0)).toBe(1);
  // The wall above the door is a wall.
  expect(openWay(plan, inside, from(0, door - 1.5, 2.7), from(0, door + 1.5, 2.7), 0)).toBeLessThan(1);
});
