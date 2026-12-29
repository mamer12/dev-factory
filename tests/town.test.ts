import { describe, expect, test } from 'vitest';
import type { Agent, State } from '../shared/types.ts';
import { DESK_ORDER, DESK_SPOTS, DOCK_SPOTS, doorstep, FRONT_SPOTS, GLASS, HOUSE, LIFT, moveAlong, planTown, type Point, REST_SPOTS, route, solids, STOREY, streetOf, toLocal, toWorld, towerOf, WELCOME, worldBox } from '../web/src/town/plan.ts';
import { count, seatAll, spotOf } from '../web/src/town/seating.ts';
import { atLift, BODY, LIFT_EXIT, type Place, pushOut, step } from '../web/src/town/walk.ts';

const project = (id: string, desks = 3, rest = 2) => ({ id, name: id.toUpperCase(), desks, rest });
const agent = (id: string, state: State = 'working', level: Agent['level'] = 'staff'): Agent => ({
  id, name: id, rank: 'lead', level, model: '', role: '', state, doing: '', activity: '', assignedBy: null, startedAt: 0, lastActiveAt: 0, helpers: 0, reach: 'copy', memoryTokens: null, repeats: 0,
});
const people = (n: number, state: State = 'working'): Agent[] => Array.from({ length: n }, (_, i) => agent(`${state}${i}`, state));
const inBox = (p: Point, b: { x0: number; x1: number; z0: number; z1: number }, room = 0): boolean => p.x > b.x0 - room && p.x < b.x1 + room && p.z > b.z0 - room && p.z < b.z1 + room;

describe('town plan', () => {
  test('no two buildings touch and none stands on a road', () => {
    const plan = planTown(streetOf(Array.from({ length: 21 }, (_, i) => project(`p${i}`))));
    for (const a of plan.houses) {
      for (const b of plan.houses) if (a !== b) expect(Math.abs(a.x - b.x) >= HOUSE.w || Math.abs(a.z - b.z) >= HOUSE.d, `${a.id} ${b.id}`).toBe(true);
      expect(Math.abs(a.x) - HOUSE.w / 2).toBeGreaterThan(4);
      for (const s of plan.streets) expect(Math.abs(a.z - s.z) - HOUSE.d / 2).toBeGreaterThan(4);
    }
  });

  test('every door opens onto its street', () => {
    const plan = planTown(streetOf(Array.from({ length: 10 }, (_, i) => project(`p${i}`))));
    for (const h of plan.houses) {
      const step = doorstep(h);
      expect(plan.streets.some((s) => Math.abs(s.z - step.z) < 8)).toBe(true);
      expect(plan.houses.some((o) => inBox(step, worldBox(o, { x0: -HOUSE.w / 2, x1: HOUSE.w / 2, z0: -HOUSE.d / 2, z1: HOUSE.d / 2 })))).toBe(false);
    }
  });

  test('a tower has a lobby, then one floor per project and more for a big team', () => {
    const tower = towerOf({ id: 'work', name: 'Work' }, [project('a', 3, 1), project('b', DESK_SPOTS.length + 1, 0), project('c', 0, 0)]);
    expect(tower.storeys.map((s) => `${s.kind}.${s.project}.${s.part}`)).toEqual(['lobby.null.0', 'office.a.0', 'office.b.0', 'office.b.1', 'office.c.0']);
  });

  test('house and world positions convert both ways', () => {
    for (const h of planTown(streetOf([project('a'), project('b')])).houses) {
      const back = toLocal(h, toWorld(h, { x: 3, z: -2 }));
      expect(back.x).toBeCloseTo(3); expect(back.z).toBeCloseTo(-2);
    }
  });

  test('people walking between places never pass through a desk', () => {
    const boxes = solids({ id: 'x', name: 'x', storeys: [{ kind: 'office', project: 'x', part: 0 }] }, 0);
    const spots = [...DESK_SPOTS, ...FRONT_SPOTS, ...REST_SPOTS, ...DOCK_SPOTS];
    for (const from of spots) for (const to of spots) {
      if (from === to) continue;
      const path = route(from, from, to);
      // The first and last steps leave or reach a chair, so only the walk between the aisles has to be clear.
      const open = path.slice(0, -1);
      for (let i = 1; i < open.length; i++) for (let k = 0; k <= 20; k++) {
        const p = { x: open[i - 1]!.x + ((open[i]!.x - open[i - 1]!.x) * k) / 20, z: open[i - 1]!.z + ((open[i]!.z - open[i - 1]!.z) * k) / 20 };
        expect(boxes.some((b) => inBox(p, b)), `${from.use} ${from.x},${from.z} to ${to.use} ${to.x},${to.z} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBe(false);
      }
    }
  });
});

describe('seating', () => {
  test('everyone keeps their place when others come and go', () => {
    const all = people(6);
    const before = seatAll(all, 1, new Map());
    const after = seatAll(all.slice(2), 1, before);
    for (const a of all.slice(2)) expect(after.get(a.id)).toEqual(before.get(a.id));
  });

  test('nobody shares a place and a full floor continues on the next', () => {
    const all = people(DESK_SPOTS.length + 4);
    const seats = [...seatAll(all, 2, new Map()).values()];
    expect(new Set(seats.map((s) => `${s.zone}${s.floor}.${s.index}`)).size).toBe(all.length);
    expect(seats.filter((s) => s.floor === 1)).toHaveLength(4);
  });

  test('people without a place are left out instead of stacked', () => {
    expect(seatAll(people(DESK_SPOTS.length + 5), 1, new Map()).size).toBe(DESK_SPOTS.length);
  });

  test('finishing sends you to the lounge, needing help makes you stand up', () => {
    const seats = seatAll([agent('a')], 1, new Map());
    const rested = seatAll([agent('a', 'finished')], 1, seats);
    expect(rested.get('a')!.zone).toBe('rest');
    expect(spotOf(seats.get('a')!, 'needs_you').use).toBe('front');
    expect(spotOf(seats.get('a')!, 'waiting_helper').use).toBe('desk');
    expect(count([agent('a'), agent('b', 'finished')])).toEqual({ desks: 1, rest: 1, docks: 0 });
  });

  test('three managers all have a desk inside the glass office', () => {
    const [, , , side] = GLASS;
    const seats = seatAll(['a', 'b', 'c'].map((id) => agent(id, 'working', 'manager')), 1, new Map());
    for (const { index } of seats.values()) {
      expect(DESK_SPOTS[index]!.x).toBeLessThan(side!.x0);
      expect(DESK_SPOTS[index]!.z).toBeLessThan(-4.1);
    }
  });

  test('managers sit in the back office, staff by the door and bots at their docks', () => {
    const seats = seatAll([agent('s'), agent('m', 'working', 'manager'), agent('t', 'working', 'team_lead'), agent('b', 'finished', 'bot')], 1, new Map());
    expect(['m', 't', 's'].map((id) => seats.get(id)!.index)).toEqual([DESK_ORDER.manager[0], DESK_ORDER.team_lead[0], DESK_ORDER.staff[0]]);
    expect(seats.get('b')).toMatchObject({ zone: 'dock', index: 0 });
  });

  test('someone who gets a team moves to the back office', () => {
    const before = seatAll([agent('a')], 1, new Map());
    expect(seatAll([agent('a', 'working', 'manager')], 1, before).get('a')!.index).toBe(DESK_ORDER.manager[0]);
  });

  test('every desk is open to everyone once their own corner is full', () => {
    for (const order of Object.values(DESK_ORDER)) expect([...order].toSorted((a, b) => a - b)).toEqual(DESK_SPOTS.map((_, i) => i));
  });
});

describe('walking', () => {
  const plan = planTown([towerOf({ id: 'work', name: 'Work' }, [project('a')]), towerOf({ id: 'home', name: 'Home' }, [project('b')])]);
  const house = plan.houses[0]!;
  const walk = (from: Place, move: Point, steps: number): Place => Array.from({ length: steps }).reduce<Place>((at) => step(plan, at, move), from);

  test('you can walk in through the door and out again', () => {
    const start = doorstep(house);
    const inside = walk({ x: start.x, z: start.z, house: null, floor: 0 }, { x: 0, z: -house.facing * 0.05 }, 130);
    expect(inside.house).toBe('work');
    expect(walk(inside, { x: 0, z: house.facing * 0.05 }, 160).house).toBeNull();
  });

  test('walls stop you, even at speed', () => {
    const p = toWorld(house, { x: 6, z: HOUSE.d / 2 + 2 });
    expect(step(plan, { ...p, house: null, floor: 0 }, { x: 0, z: -house.facing * 6 }).house).toBeNull();
  });

  test('upstairs there is no door to fall out of', () => {
    const p = toWorld(house, { x: 0, z: HOUSE.d / 2 - 1 });
    expect(walk({ ...p, house: 'work', floor: 1 }, { x: 0, z: house.facing * 0.1 }, 60)).toMatchObject({ house: 'work', floor: 1 });
  });

  test('the edge of town holds', () => {
    const far = walk({ x: 0, z: 0, house: null, floor: 0 }, { x: 1, z: 0 }, 500);
    expect(far.x).toBeLessThanOrEqual(plan.x1);
  });

  test('being inside furniture always ends outside it', () => {
    const b = { x0: 0, z0: 0, x1: 2, z1: 1 };
    for (const p of [{ x: 0.1, z: 0.5 }, { x: 1.9, z: 0.5 }, { x: 1, z: 0.1 }, { x: 1, z: 0.9 }]) expect(inBox(pushOut(p, [b]), b, BODY - 0.001)).toBe(false);
  });

  test('the lift is found only inside, and you step out clear of it', () => {
    const exit = { ...toWorld(house, LIFT_EXIT), house: 'work', floor: 1 };
    expect(atLift(house, exit)).toBe(true);
    expect(atLift(house, { ...exit, house: null })).toBe(false);
    expect(atLift({ ...house, storeys: house.storeys.slice(0, 1) }, exit)).toBe(false);
    expect(solids(house, 1).some((b) => inBox(LIFT_EXIT, b, BODY - 0.01))).toBe(false);
    expect(Math.abs(LIFT.x)).toBeLessThan(HOUSE.w / 2);
    expect(STOREY).toBeGreaterThan(3);
  });
});

test('a project called Reception does not share a building with the real one', () => {
  expect(new Set([WELCOME, ...streetOf([project('reception')])].map((h) => h.id)).size).toBe(2);
});

test('a building that moves takes its visitor along, turned with the building', () => {
  const [, near, across] = planTown([WELCOME, ...streetOf([{ id: 'a', name: 'A', desks: 1, rest: 0 }, { id: 'b', name: 'B', desks: 1, rest: 0 }])]).houses;
  const inside = { x: 2, z: -3 };
  const moved = moveAlong(near!, { ...across!, facing: near!.facing === 1 ? -1 : 1 }, toWorld(near!, inside), 0.5);
  expect(toLocal({ ...across!, facing: near!.facing === 1 ? -1 : 1 }, moved)).toEqual({ x: expect.closeTo(2), z: expect.closeTo(-3) });
  expect(moved.yaw).toBeCloseTo(0.5 + Math.PI);
});
