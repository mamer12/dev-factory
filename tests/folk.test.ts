import { Ray, Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { Agent, Department, Parcel } from '../shared/types.ts';
import { FOLK, folkOf, news, sayAt } from '../web/src/folk.ts';
import { wear } from '../web/src/town/looks.ts';
import { CART, planTown, streetOf } from '../web/src/town/plan.ts';
import { wayTo } from '../web/src/town/path.ts';
import { dice } from '../web/src/town/random.ts';
import { Stroll } from '../web/src/town/stroll.ts';
import { Townsfolk } from '../web/src/town/townsfolk.ts';
import { step } from '../web/src/town/walk.ts';

const FRAME = 1 / 60;
const agent = (id: string, state: Agent['state'], lastActiveAt = 1): Agent => ({ id, name: `N${id}`, state, lastActiveAt }) as Agent;
const shop = (agents: Agent[], id = 'shop'): Department => ({ id, name: `The ${id}`, agents }) as Department;

test('people in town only pass on what the office really knows', () => {
  expect(news({ departments: [shop([agent('a', 'finished')])], parcels: [] })).toEqual([{ text: expect.stringContaining('No news') }]);
  const said = news({
    departments: [shop([agent('a', 'needs_you', 5), agent('b', 'needs_you', 2)]), shop([agent('c', 'working'), agent('d', 'working')], 'bakery')],
    parcels: [{ filed: null, at: Date.now() } as Parcel],
  });
  expect(said[0]).toMatchObject({ text: expect.stringContaining('Nb at The shop'), go: { focus: { level: 'person', id: 'b', departmentId: 'shop' } } }); // who waited longest
  expect(said.map((s) => s.go?.label)).toEqual(['Go to Nb', 'Go to Na', 'See the shelf', 'Go to The bakery']);
});

test('they say hello, then news and small talk in turn, and never run out', () => {
  const quiet = { departments: [], parcels: [] };
  for (const folk of FOLK) {
    expect(sayAt(folk, quiet, 0).text).toBe(folk.hello);
    const said = Array.from({ length: 1 + folk.lines.length }, (_, i) => sayAt(folk, quiet, i + 1).text);
    expect(new Set(said).size).toBe(said.length); // nothing twice in one round
    expect(sayAt(folk, quiet, said.length + 1).text).toBe(said[0]);
    expect(folk.who).toMatch(/^the /); // what they do, so nobody takes them for an agent
  }
  expect(FOLK.filter((f) => f.sells)).toHaveLength(1);
});

test('someone walks their piece of pavement for minutes, smoothly and never off it', () => {
  for (const seed of [1, 2, 3, 4]) {
    const beat = { x0: 10, x1: 40, z: 6 };
    const who = new Stroll(beat, dice(seed));
    let walked = 0;
    for (let t = 0; t < 180; t += FRAME) {
      const before = who.at;
      who.update(FRAME, null, false);
      const far = Math.hypot(who.at.x - before.x, who.at.z - before.z);
      expect(far).toBeLessThan(0.03);
      walked += far;
      expect(Math.abs(who.at.z - beat.z)).toBeLessThan(1.6);
      expect(who.at.x).toBeGreaterThan(beat.x0 - 1.6);
      expect(who.at.x).toBeLessThan(beat.x1 + 1.6);
    }
    expect(walked).toBeGreaterThan(20);
  }
});

test('they notice you, wave, look at you while you talk, and go on after', () => {
  const who = new Stroll({ x0: 10, x1: 40, z: 6 }, dice(3), { x: 20, z: 6 });
  const you = { x: 20, z: 4 };
  who.update(FRAME, you, false);
  expect(who.act).toBe('wave');
  who.speak();
  for (let t = 0; t < 2; t += FRAME) who.update(FRAME, you, true);
  expect(who.act).toBe('talk');
  expect(Math.abs(Math.cos(who.yaw) + 1)).toBeLessThan(0.05); // towards you, at -z
  for (let t = 0; t < 4; t += FRAME) who.update(FRAME, you, true);
  expect([who.act, who.speed < 0.02]).toEqual(['stand', true]);
  let moved = false;
  for (let t = 0; t < 40; t += FRAME) { who.update(FRAME, null, false); moved ||= who.act === 'walk'; }
  expect(moved).toBe(true);
});

test('the tea seller is found from the front, and nobody walks through the cart', () => {
  wear('cartoon', 'day');
  const plan = planTown(streetOf([{ id: 'shop', name: 'Shop', desks: 2, rest: 1 }]));
  const town = new Townsfolk(plan, () => {});
  expect(town.near({ x: 4.8, z: 6.2 }, { x: 1, z: 0 })?.id).toBe('seller');
  expect(town.near({ x: 4.8, z: 6.2 }, { x: -1, z: 0 })).toBeNull();
  const found = town.under(new Ray(new Vector3(0, 1.6, CART.z), new Vector3(1, 0, 0)), { x: 0, z: CART.z })!;
  expect(found.id).toBe('seller');
  const way = wayTo(plan, { x: 0, z: 6, house: null, floor: 0 }, { x: 7.9, z: 6.2 });
  expect(way.length).toBeGreaterThan(1);
  let at: { x: number; z: number; house: string | null; floor: number } = { x: 4, z: CART.z, house: null, floor: 0 };
  for (let i = 0; i < 60; i++) at = step(plan, at, { x: 0.1, z: 0 });
  expect(Math.abs(at.x - CART.x) < CART.w / 2 && Math.abs(at.z - CART.z) < CART.d / 2).toBe(false);
  town.dispose();
  expect(folkOf('nobody')).toBeUndefined();
});
