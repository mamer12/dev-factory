import type { Garden } from './land.ts';

/** Pure town planning: streets, buildings, desks and seats. All lengths are metres. No Three.js here. */

export const ROAD = 8;
export const PAVEMENT = 4;
export const KERB = 0.14;
export const STOREY = 3.5;
export const HOUSE = { w: 22, d: 16 } as const;
export const DOOR = { w: 2.2, h: 2.6 } as const;
export const WALL_THICK = 0.3;
/** From the floor of a storey to its ceiling. */
export const CEILING_LOW = STOREY - 0.32;
const GAP = 6;
const GARDEN = 8;
const AVENUE = ROAD + PAVEMENT * 2;
const PER_SIDE = 4;
const PER_STREET = PER_SIDE * 2;
const STREET_PITCH = AVENUE + HOUSE.d * 2 + GARDEN;
const MOST_FLOORS = 40;

export interface Point { x: number; z: number }
export interface Box { x0: number; z0: number; x1: number; z1: number }
export type Use = 'desk' | 'front' | 'sofa' | 'table' | 'stand' | 'dock';
/** A place for one person inside a floor. `yaw` 0 looks at the front wall. `out` is where they step out to. */
export interface Spot extends Point { yaw: number; use: Use; out: Point }

/** What one storey is used for. `part` counts up when one project needs several floors. */
export interface Storey { kind: 'lobby' | 'office'; project: string | null; part: number }
export interface Building { id: string; name: string; storeys: readonly Storey[] }
export interface House extends Point, Building {
  index: number;
  /** 1 = the front looks to +z, -1 = to -z. */
  facing: 1 | -1;
}
export interface Street { z: number }
export interface TownPlan { houses: House[]; streets: Street[]; x0: number; x1: number; z0: number; z1: number; start: Point & { yaw: number }; /** Solid things that stand in the street. */ stands: readonly Box[]; /** Only the calm town has one. */ garden?: Garden }

const DESK_X = [-8.6, -5.2, -1.8, 1.6] as const;
const DESK_Z = [-5.5, -2.4, 0.7] as const;
export const DESK = { w: 1.7, d: 0.8, h: 0.74 } as const;
const AISLE = 1.7;
const HALL_Z = 2.6;

export const DESKS: readonly Point[] = [...DESK_Z].reverse().flatMap((z) => DESK_X.map((x) => ({ x, z })));
export const DESK_SPOTS: readonly Spot[] = DESKS.map(({ x, z }) => ({ x, z: z - 0.72, yaw: 0, use: 'desk', out: { x: x + AISLE, z: z - 0.72 } }));
const inOffice = (p: Point): boolean => p.z < -5 && p.x < 0;
/** Standing in front of your own desk, where a visitor sees you first. In the glass office that means turned to the way in. */
export const FRONT_SPOTS: readonly Spot[] = DESKS.map(({ x, z }) => ({ x: x + 0.3, z: z + 0.95, yaw: inOffice({ x, z }) ? 1.33 : 0, use: 'front', out: { x: x + AISLE, z: z + 0.95 } }));

/** Desk numbers by who sits there first. Managers have the glass office, team leads the column beside the bots, and the rest is for everyone else. */
export const DESK_ORDER = {
  manager: [8, 9, 10, 6, 5, 4, 2, 1, 0, 3, 7, 11], team_lead: [11, 7, 3, 6, 2, 5, 1, 4, 0, 10, 9, 8], staff: [0, 1, 2, 4, 5, 6, 3, 7, 11, 10, 9, 8],
} as const;
const DOCK_LANE = 3.55;
/** Where bots stand and charge. */
export const DOCK_SPOTS: readonly Spot[] = [-4.3, -5.6, -6.9].flatMap((z) => [4.7, 5.65, 6.6, 7.55].map((x): Spot => ({ x, z, yaw: 0, use: 'dock', out: { x: DOCK_LANE, z: z + 0.65 } })));
/** Glass walls of the managers' office, with three ways in. */
export const GLASS: readonly Box[] = [
  { x0: -10.7, x1: -7.5, z0: -4.1, z1: -4 }, { x0: -6.3, x1: -4.1, z0: -4.1, z1: -4 }, { x0: -2.9, x1: -0.75, z0: -4.1, z1: -4 }, { x0: 0.4, x1: 0.5, z0: -7.7, z1: -4 },
];

/** The whiteboard on the back wall, over the bots. `y` is its middle. */
export const BOARD = { x: 6.1, y: 1.85, w: 3.5, h: 1.45 } as const;
export const LIFT = { x: 9.4, z: -6.4, size: 2.3 } as const;
export const SOFA = { x: 9.9, z: 2.6, long: 2.7 } as const;
export const CHAIRS: readonly Point[] = [{ x: 6.7, z: 1.8 }, { x: 6.7, z: 3.4 }];
export const LOW_TABLE = { x: 8.25, z: 2.6 } as const;
export const COUNTER = { x: 10.3, z: -2.2, long: 2.6 } as const;
export const TABLE = { x: -7.4, z: 5.3, w: 2.6, d: 1 } as const;
export const RECEPTION = { x: -5.4, z: -2, w: 3.6, d: 0.8 } as const;
/** Behind the counter. */
export const WELCOME_SPOT: Spot = { x: RECEPTION.x, z: RECEPTION.z - 0.75, yaw: 0, use: 'front', out: { x: RECEPTION.x, z: RECEPTION.z - 0.75 } };
/** Finished work waits here. */
export const SHELF = { x: 2.7, z: -7.35, w: 4.2, d: 0.5 } as const;
const LOUNGE_X = 7.7;

const table = (x: number, back: boolean): Spot => ({ x: TABLE.x + x, z: TABLE.z + (back ? -0.85 : 0.85), yaw: back ? 0 : Math.PI, use: 'table', out: { x: TABLE.x + (x < 0 ? -2 : 2), z: TABLE.z + (back ? -0.95 : 0.95) } });
export const REST_SPOTS: readonly Spot[] = [
  { x: SOFA.x, z: 1.8, yaw: -Math.PI / 2, use: 'sofa', out: { x: LOUNGE_X, z: 1 } },
  { x: COUNTER.x - 1, z: -1.7, yaw: Math.PI / 2, use: 'stand', out: { x: LOUNGE_X, z: -1.7 } },
  table(-0.65, true), table(0.65, false),
  { x: CHAIRS[1]!.x, z: CHAIRS[1]!.z, yaw: Math.PI / 2, use: 'sofa', out: { x: 5.6, z: 3.4 } },
  { x: SOFA.x, z: 3.4, yaw: -Math.PI / 2, use: 'sofa', out: { x: LOUNGE_X, z: 4.3 } },
  { x: -1.6, z: 6.2, yaw: 0.35, use: 'stand', out: { x: -1.6, z: 5 } },
  { x: CHAIRS[0]!.x, z: CHAIRS[0]!.z, yaw: Math.PI / 2, use: 'sofa', out: { x: 5.6, z: 1.8 } },
  table(0.65, true), table(-0.65, false),
  { x: COUNTER.x - 1.05, z: -2.8, yaw: Math.PI / 2 + 0.4, use: 'stand', out: { x: LOUNGE_X, z: -2.8 } },
  { x: 3.6, z: 6, yaw: -2.6, use: 'stand', out: { x: 3.6, z: 5 } },
];

export function floorsFor(desks: number, rest: number, docks = 0): number {
  return Math.max(1, Math.ceil(docks / DOCK_SPOTS.length), Math.ceil(desks / DESK_SPOTS.length), Math.ceil(rest / REST_SPOTS.length));
}

export interface Project { id: string; name: string; desks: number; rest: number; docks?: number }
const offices = (p: Project): Storey[] => Array.from({ length: floorsFor(p.desks, p.rest, p.docks) }, (_, part) => ({ kind: 'office', project: p.id, part }));

/** Every project has its own building. */
export const streetOf = (projects: readonly Project[]): Building[] => projects.map((p) => ({ id: p.id, name: p.name, storeys: offices(p).slice(0, MOST_FLOORS) }));

/** Where you arrive when every project has its own building. */
export const WELCOME: Building = { id: 'lobby:reception', name: 'Reception', storeys: [{ kind: 'lobby', project: null, part: 0 }] };

/** One tower per space: a lobby, then a floor for every project. */
export function towerOf(space: { id: string; name: string }, projects: readonly Project[]): Building {
  return { id: space.id, name: space.name, storeys: [{ kind: 'lobby', project: null, part: 0 }, ...projects.flatMap(offices).slice(0, MOST_FLOORS - 1)] as Storey[] };
}

/** The tea cart, on the corner where you begin. */
export const CART = { x: 6.1, z: 6.2, w: 0.95, d: 1.9 } as const;

/** Buildings line both sides of parallel streets, closest to the crossing first and facing each other. */
export function planTown(buildings: readonly Building[]): TownPlan {
  const houses = buildings.map((building, index): House => {
    const street = Math.floor(index / PER_STREET);
    const place = index % PER_STREET;
    const north = place % 2 === 0;
    const step = Math.floor(place / 2);
    const side = step % 2 === 0 ? -1 : 1;
    const x = side * (AVENUE / 2 + HOUSE.w / 2 + 1 + Math.floor(step / 2) * (HOUSE.w + GAP));
    const z = street * STREET_PITCH + (north ? -1 : 1) * (AVENUE / 2 + HOUSE.d / 2);
    return { ...building, index, x, z, facing: north ? 1 : -1 };
  });
  const streets = Array.from({ length: Math.max(1, Math.ceil(buildings.length / PER_STREET)) }, (_, i) => ({ z: i * STREET_PITCH }));
  const reach = AVENUE / 2 + 2 * (HOUSE.w + GAP) + 4;
  return {
    houses, streets, x0: -reach, x1: reach,
    z0: -(AVENUE / 2 + HOUSE.d + GARDEN / 2), z1: streets.at(-1)!.z + AVENUE / 2 + HOUSE.d + GARDEN / 2,
    start: { x: -3, z: ROAD / 2 + 2, yaw: -2.2 },
    stands: [{ x0: CART.x - CART.w / 2, x1: CART.x + CART.w / 2, z0: CART.z - CART.d / 2, z1: CART.z + CART.d / 2 }],
  };
}

export const toWorld = (h: House, p: Point): Point => ({ x: h.x + h.facing * p.x, z: h.z + h.facing * p.z });
export const toLocal = (h: House, p: Point): Point => ({ x: h.facing * (p.x - h.x), z: h.facing * (p.z - h.z) });
export const worldYaw = (h: House, yaw: number): number => (h.facing === 1 ? yaw : yaw + Math.PI);
/** The same spot in a building that now stands somewhere else, or on another floor's plan. */
export const moveAlong = (from: House, to: House, p: Point, yaw: number): Point & { yaw: number } => ({ ...toWorld(to, toLocal(from, p)), yaw: from.facing === to.facing ? yaw : yaw + Math.PI });
export const isInside = (h: House, p: Point): boolean => Math.abs(p.x - h.x) < HOUSE.w / 2 && Math.abs(p.z - h.z) < HOUSE.d / 2;
/** On the pavement, looking at the door. */
export const doorstep = (h: House, away = 4.5): Point & { yaw: number } => ({ ...toWorld(h, { x: 0, z: HOUSE.d / 2 + away }), yaw: worldYaw(h, Math.PI) });

const around = (p: Point, w: number, d: number): Box => ({ x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z - d / 2, z1: p.z + d / 2 });

/** What nobody can see over: outer walls and the lift. */
export function wallsOf(house: Building, floor: number): Box[] {
  const { w, d } = HOUSE;
  const t = WALL_THICK;
  const side = (w - DOOR.w) / 2;
  return [
    around({ x: 0, z: -d / 2 + t / 2 }, w, t), around({ x: -w / 2 + t / 2, z: 0 }, t, d), around({ x: w / 2 - t / 2, z: 0 }, t, d),
    ...(floor === 0 ? [-1, 1].map((s) => around({ x: s * (DOOR.w + side) / 2, z: d / 2 - t / 2 }, side, t)) : [around({ x: 0, z: d / 2 - t / 2 }, w, t)]),
    ...(house.storeys.length > 1 ? [around(LIFT, LIFT.size, LIFT.size)] : []),
  ];
}

/** Everything solid on one floor, relative to the house. */
export function solids(house: Building, floor: number): Box[] {
  const walls = [
    ...wallsOf(house, floor),
    around(SOFA, 0.95, SOFA.long), ...CHAIRS.map((p) => around(p, 0.8, 0.8)), around(LOW_TABLE, 0.6, 1.2),
  ];
  if (house.storeys[floor]?.kind === 'lobby') return [...walls, around(RECEPTION, RECEPTION.w, RECEPTION.d), around(SHELF, SHELF.w, SHELF.d)];
  return [...walls, ...GLASS, ...DESKS.map((p) => around(p, DESK.w, DESK.d)), around(COUNTER, 0.65, COUNTER.long), around(TABLE, TABLE.w, TABLE.d)];
}

export const worldBox = (h: House, b: Box): Box => {
  const p = toWorld(h, { x: b.x0, z: b.z0 });
  const q = toWorld(h, { x: b.x1, z: b.z1 });
  return { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), z0: Math.min(p.z, q.z), z1: Math.max(p.z, q.z) };
};

/** The way from one spot to another, along the aisles and never through a desk. */
export function route(from: Point, start: Spot, end: Spot): Point[] {
  const via = Math.abs(start.out.x - end.out.x) < 0.1 ? [] : [{ x: start.out.x, z: HALL_Z }, { x: end.out.x, z: HALL_Z }];
  const all = [start.out, ...via, end.out, { x: end.x, z: end.z }];
  return all.filter((p, i) => Math.hypot(p.x - (all[i - 1] ?? from).x, p.z - (all[i - 1] ?? from).z) > 0.05);
}
