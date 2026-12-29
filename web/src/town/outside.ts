import * as T from 'three';
import { type Box, DOOR, HOUSE, type House, KERB, PAVEMENT, ROAD, STOREY, type TownPlan, WALL_THICK } from './plan.ts';
import { type Hole, Parts } from './parts.ts';
import { type Band, bandAround } from './glow.ts';
import { look } from './looks.ts';
import { dice } from './random.ts';
import { mountains, storyEntrance, storyRoof, storyStreets, timber } from './story.ts';
import { type Inside, material, type MaterialName, signTexture } from './textures.ts';
import { floorOf, themeOf } from './themes.ts';

export const wallOf = (h: House): MaterialName => { const { walls } = look(); return walls[h.index % walls.length]!; };
const CLOTHS: readonly MaterialName[] = ['clothTeal', 'clothCoral', 'clothBlue', 'clothSun', 'clothPlum', 'clothLeaf'];

export const FRONT_WINDOWS: readonly Hole[] = [-7.6, -3.4, 3.4, 7.6].map((x) => ({ x, y: 0.5, w: 3.7, h: 2.35 }));
const DOOR_HOLE: Hole = { x: 0, y: 0, w: DOOR.w, h: DOOR.h };
const UPPER: readonly Hole[] = [-8.8, -5.28, -1.76, 1.76, 5.28, 8.8].map((x) => ({ x, y: 0.85, w: 2.7, h: 2 }));
const SIDES: readonly Hole[] = [-5.4, -1.8, 1.8, 5.4].map((x) => ({ x, y: 0.95, w: 2.4, h: 1.85 }));
export const holesOf = (side: 'front' | 'side' | 'back', floor: number): readonly Hole[] => (
  side === 'back' ? [] : side === 'side' ? SIDES : floor === 0 ? [...FRONT_WINDOWS, DOOR_HOLE] : UPPER);

/** The four walls: where the outer face stands and which way it looks. */
export const FACES = [
  { side: 'front', w: HOUSE.w, x: 0, z: HOUSE.d / 2, yaw: 0 }, { side: 'back', w: HOUSE.w, x: 0, z: -HOUSE.d / 2, yaw: Math.PI },
  { side: 'side', w: HOUSE.d, x: HOUSE.w / 2, z: 0, yaw: Math.PI / 2 }, { side: 'side', w: HOUSE.d, x: -HOUSE.w / 2, z: 0, yaw: -Math.PI / 2 },
] as const;

/** Glass, frames and sills for one opening on one wall. */
function glaze(parts: Parts, o: Hole, face: (typeof FACES)[number], y0: number): void {
  const dir = { x: Math.sin(face.yaw), z: Math.cos(face.yaw) };
  const put = (name: MaterialName, w: number, h: number, d: number, along: number, y: number, out: number): void => {
    parts.box(name, w, h, d, face.x + dir.z * along + dir.x * out, y0 + y, face.z - dir.x * along + dir.z * out, face.yaw);
  };
  put('glass', o.w, o.h, 0.02, o.x, o.y, -0.14);
  const bars = Math.max(1, Math.round(o.w / 1.3));
  for (let i = 0; i <= bars; i++) put('blackMetal', 0.06, o.h, 0.09, o.x - o.w / 2 + (o.w * i) / bars, o.y, -0.14);
  for (const y of [o.y, o.y + o.h - 0.06]) put('blackMetal', o.w, 0.06, 0.09, o.x, y, -0.14);
  put('concrete', o.w + 0.2, 0.09, 0.22, o.x, o.y - 0.09, 0.03);
}

export interface Shell {
  group: T.Group;
  /** One group per storey, so a building can be opened from above. */
  storeys: { group: T.Group; inside: Inside; /** What you see through the glass while the floor is not built: a lit or a dark room. */ blinds: T.Mesh; lit: boolean; /** Drawn around the floor while someone is at work. */ band: T.Group | null }[];
  roof: T.Group;
}

function storey(h: House, floor: number): Parts {
  const parts = new Parts();
  const skin = wallOf(h);
  const y = floor * STOREY;
  for (const face of FACES) {
    const holes = holesOf(face.side, floor);
    parts.wall(skin, face.w, STOREY, WALL_THICK, holes, face.x - Math.sin(face.yaw) * WALL_THICK, y, face.z - Math.cos(face.yaw) * WALL_THICK, face.yaw);
    for (const o of holes) if (o !== DOOR_HOLE) glaze(parts, o, face, y);
  }
  if (look().land === 'story') timber(parts, floor);
  if (floor > 0) parts.box('concrete', HOUSE.w + 0.12, 0.2, HOUSE.d + 0.12, 0, y - 0.2, 0);
  else parts.box('concrete', HOUSE.w + 0.16, 0.24, HOUSE.d + 0.16, 0, -0.24, 0);
  return parts;
}

function roofOf(h: House): T.Group {
  if (look().land === 'story') return storyRoof(h);
  const parts = new Parts();
  const skin = wallOf(h);
  const top = h.storeys.length * STOREY;
  parts.box('concrete', HOUSE.w + 0.3, 0.22, HOUSE.d + 0.3, 0, top, 0);
  for (const face of FACES) parts.box(skin, face.w, 0.75, 0.25, face.x - Math.sin(face.yaw) * 0.13, top + 0.2, face.z - Math.cos(face.yaw) * 0.13, face.yaw);
  parts.box('metal', 2.6, 1.2, 1.8, -5, top + 0.22, -3).box('metal', 1.4, 0.9, 1.4, 1, top + 0.22, -4.4).tube('metal', 0.18, 1.7, 5, top + 0.2, -3);
  return parts.bake();
}

/** Striped cloth over a shop window. */
function awning(parts: Parts, x: number, y: number, front: number, wide: number, cloth: MaterialName): void {
  const stripes = 8;
  const w = wide / stripes;
  for (let i = 0; i < stripes; i++) {
    const at = x - wide / 2 + w * (i + 0.5);
    parts.add(i % 2 ? 'whitePaint' : cloth, new T.BoxGeometry(w, 0.04, 1.25).rotateX(0.42), at, y, front + 0.58);
    parts.box(i % 2 ? 'whitePaint' : cloth, w, 0.2, 0.03, at, y - 0.46, front + 1.15);
  }
}

function flowers(parts: Parts, x: number, z: number, roll: () => number): void {
  parts.soft('terracotta', 0.62, 0.42, 0.42, x, 0, z, 0, 0.05).add('leavesDark', new T.SphereGeometry(0.3, 12, 8).scale(1, 0.6, 0.68), x, 0.46, z);
  for (let i = 0; i < 12; i++) parts.add((['blossom', 'yellowPaint', 'clothCoral'] as const)[i % 3]!, new T.SphereGeometry(0.05 + roll() * 0.02, 8, 6), x + (roll() - 0.5) * 0.5, 0.56 + roll() * 0.11, z + (roll() - 0.5) * 0.3);
}

/** Canopy, door frame and two lamps, with the name above. */
function entrance(name: string, index: number): T.Group {
  if (look().land === 'story') return storyEntrance(name, index);
  const parts = new Parts();
  const front = HOUSE.d / 2;
  const roll = dice(index + 61);
  for (const o of FRONT_WINDOWS) awning(parts, o.x, o.y + o.h + 0.28, front, o.w + 0.2, CLOTHS[index % CLOTHS.length]!);
  for (const x of [-10.4, -5.5, 5.5, 10.4]) flowers(parts, x, front + 0.3, roll);
  parts.box('blackMetal', DOOR.w + 1.8, 0.14, 1.5, 0, DOOR.h + 0.12, front + 0.7);
  for (const s of [-1, 1]) parts.box('blackMetal', 0.1, DOOR.h, 0.24, (s * DOOR.w) / 2, 0, front - 0.14);
  for (const x of [-1.42, 1.42]) parts.box('blackMetal', 0.12, 0.3, 0.12, x, 1.9, front + 0.07).box('lamp', 0.09, 0.2, 0.09, x, 1.95, front + 0.16);
  const group = parts.bake();
  const board = new T.Mesh(new T.PlaneGeometry(7, 0.8), new T.MeshStandardMaterial({ map: signTexture(name, '#fbf7ee', '#20252b', 1024, 117), roughness: 0.6 }));
  board.userData.own = true;
  board.position.set(0, DOOR.h + 0.72, front + 0.05);
  return group.add(board);
}

/** Paper windows only glow. Glass ones show the room behind them. */
function behind(inside: Inside, lit: boolean): T.Material {
  if (look().land === 'story') return material(lit ? 'warmRoom' : 'darkRoom');
  const isHall = inside.floor === 'paving';
  return material(isHall ? (lit ? 'litHall' : 'quietHall') : lit ? 'litRooms' : 'quietRooms', inside);
}

function blindsOf(floor: number, inside: Inside, lit: boolean): T.Mesh {
  const parts = new Parts();
  for (const face of FACES) for (const o of holesOf(face.side, floor)) {
    const dir = { x: Math.sin(face.yaw), z: Math.cos(face.yaw) };
    parts.box('darkRoom', o.w + 0.05, o.h + 0.05, 0.02, face.x + dir.z * o.x - dir.x * 0.36, floor * STOREY + o.y - 0.02, face.z - dir.x * o.x - dir.z * 0.36, face.yaw);
  }
  const blinds = parts.bake(false).children[0] as T.Mesh;
  blinds.material = behind(inside, lit);
  blinds.receiveShadow = false;
  return blinds;
}

/** Walls, windows, door, roof and sign of one building. */
export function buildShell(h: House, lit: readonly boolean[]): Shell {
  const group = new T.Group();
  group.position.set(h.x, KERB, h.z);
  group.rotation.y = h.facing === 1 ? 0 : Math.PI;
  const storeys = h.storeys.map((one, floor) => {
    const inside: Inside = { accent: themeOf(h, floor).wall, floor: floorOf(one, floor) };
    const own = storey(h, floor).bake();
    if (floor === 0) own.add(entrance(h.name, h.index));
    const blinds = blindsOf(floor, inside, lit[floor] ?? false);
    group.add(own.add(blinds));
    return { group: own, inside, blinds, lit: lit[floor] ?? false, band: null };
  });
  const roof = roofOf(h);
  group.add(roof);
  return { group, storeys, roof };
}

/** Switches the light behind the windows of one storey. */
export function light(shell: Shell, floor: number, lit: boolean): void {
  const s = shell.storeys[floor];
  if (!s || s.lit === lit) return;
  s.lit = lit;
  s.blinds.material = behind(s.inside, lit);
}

/** Draws or removes the bright line that says: someone is at work here, or needs you. */
export function mark(shell: Shell, floor: number, kind: Band | null): void {
  const s = shell.storeys[floor];
  if (!s || (s.band?.name ?? null) === kind) return;
  if (s.band) discardShared(s.band);
  s.band = kind && bandAround(floor, kind);
  if (s.band) s.group.add(s.band);
}
const discardShared = (group: T.Group): void => { group.removeFromParent(); group.traverse((o) => { if (o instanceof T.Mesh) o.geometry.dispose(); }); };

/** The model-town tree: a trunk and a few soft balls, sometimes in blossom. */
function roundTree(parts: Parts, x: number, z: number, tall: number, wide: number, roll: () => number): void {
  const [crown, under]: readonly [MaterialName, MaterialName] = roll() < 0.25 ? ['blossom', 'blossom'] : roll() < 0.5 ? ['leavesDark', 'leaves'] : ['leaves', 'leavesDark'];
  parts.tube('bark', 0.17, tall + 0.5, x, KERB, z, 0.1, 12).add(crown, new T.SphereGeometry(wide * 0.92, 24, 18), x, KERB + tall + 1.1, z);
  for (let i = 0; i < 3; i++) { const a = i * 2.1 + roll() * 2; parts.add(i ? crown : under, new T.SphereGeometry(wide * (0.5 + roll() * 0.14), 20, 14), x + Math.cos(a) * wide * 0.66, KERB + tall + 0.6 + roll() * 0.7, z + Math.sin(a) * wide * 0.66); }
  parts.tube('paving', 0.75, 0.05, x, KERB, z, 0.7, 24);
}

/** Leaves are many small painted twigs around the crown. Their light comes from the crown's round shape, which keeps it soft. */
function tree(parts: Parts, x: number, z: number, roll: () => number): void {
  parts.post(x, z, 0.3);
  const tall = 2.5 + roll() * 0.9;
  const wide = 1.5 + roll() * 0.5;
  if (look().palette) { roundTree(parts, x, z, tall, wide, roll); return; }
  parts.tube('bark', 0.16, tall + 0.7, x, KERB, z, 0.07, 10);
  for (let i = 0; i < 4; i++) { const a = i * 1.6 + roll(); parts.add('bark', new T.CylinderGeometry(0.02, 0.055, 1.5, 6).translate(0, 0.75, 0).rotateZ(0.75).rotateY(a), x, KERB + tall * 0.85, z); }
  // One big ball of leaves with smaller ones around it, so no two crowns have the same outline.
  const high = 0.85 + roll() * 0.4;
  const balls = [{ x: 0, y: 0, z: 0, r: 0.8 }, ...[0, 1, 2, 3, 4].map((i) => { const a = i * 1.257 + roll(); return { x: Math.cos(a) * 0.52, y: (roll() - 0.45) * 0.8, z: Math.sin(a) * 0.52, r: 0.42 + roll() * 0.18 }; })];
  for (let i = 0; i < 144; i++) {
    const ball = balls[i % 2 ? 0 : 1 + ((i / 2) % 5)]!;
    const up = 1 - (2 * (i + 0.5)) / 144;
    const a = i * 2.39996;
    const r = 0.55 + 0.45 * Math.cbrt(roll());
    const flat = Math.sqrt(1 - up * up);
    const n = new T.Vector3(Math.cos(a) * flat, up, Math.sin(a) * flat);
    const size = 0.85 + roll() * 0.55;
    const card = new T.PlaneGeometry(size, size).rotateX(roll() * 3).rotateY(roll() * 6).rotateZ(roll() * 3);
    const at = card.attributes.position as T.BufferAttribute;
    for (let k = 0; k < at.count; k++) card.attributes.normal!.setXYZ(k, n.x, Math.max(0.15, n.y * 0.6 + 0.5), n.z);
    parts.add('foliage', card, x + (ball.x + n.x * ball.r * r) * wide, KERB + tall + 1.15 + (ball.y + n.y * ball.r * r) * wide * high, z + (ball.z + n.z * ball.r * r) * wide, 0, true);
  }
  parts.box('blackMetal', 1.3, 0.03, 1.3, x, KERB, z);
}

function lampPost(parts: Parts, x: number, z: number, toRoad: number): void {
  parts.post(x, z, 0.2);
  parts.tube('blackMetal', 0.12, 0.5, x, KERB, z, 0.09).tube('blackMetal', 0.06, 5, x, KERB, z, 0.045);
  parts.box('blackMetal', 0.07, 0.07, 1.3, x, 5.05, z + toRoad * 0.6).box('blackMetal', 0.24, 0.1, 0.6, x, 5, z + toRoad * 1.2).box('lamp', 0.18, 0.03, 0.5, x, 4.975, z + toRoad * 1.2);
  if (look().night) parts.add('pool', new T.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), x, KERB + 0.03, z + toRoad * 1.2, 0, true);
}

function bench(parts: Parts, x: number, z: number, yaw: number): void {
  parts.post(x, z, 1.8, 0.5);
  for (const o of [-0.17, 0, 0.17]) parts.box('deskWood', 1.8, 0.05, 0.14, x, KERB + 0.44, z + o, yaw);
  for (const s of [-0.7, 0.7]) parts.box('blackMetal', 0.06, 0.44, 0.46, x + s, KERB, z, yaw);
}

/** Roads, pavements, crossings, trees and lamps for the whole town. */
export function buildStreets(plan: TownPlan): { group: T.Group; posts: Box[] } {
  if (look().land === 'story') return storyStreets(plan);
  const parts = new Parts();
  const roll = dice(41);
  const far = 260;
  const midZ = (plan.z0 + plan.z1) / 2;
  parts.ground('grass', 1600, 1600, 0, -0.06, midZ);
  parts.ground('asphalt', ROAD, far * 2, 0, 0.004, midZ);
  const edge = ROAD / 2 + PAVEMENT / 2;
  for (const { z } of plan.streets) {
    parts.ground('asphalt', far * 2, ROAD, 0, 0, z);
      for (const side of [-1, 1]) for (const s of [-1, 1]) {
      const long = far - ROAD / 2;
      parts.box('paving', long, KERB, PAVEMENT, side * (ROAD / 2 + long / 2), 0, z + s * edge);
      parts.box('concrete', long, KERB + 0.01, 0.16, side * (ROAD / 2 + long / 2), 0, z + s * (ROAD / 2 + 0.08));
    }
    for (let x = -far; x < far; x += 5) if (Math.abs(x + 1.2) > ROAD / 2 + 4) parts.ground('whitePaint', 2.4, 0.13, x + 1.2, 0.012, z);
    // Zebra crossings on all four sides of the crossing.
    for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) parts.ground('whitePaint', 2.6, 0.55, s * (ROAD / 2 + 1.9), 0.014, z + i * 1.1).ground('whitePaint', 0.55, 2.6, i * 1.1, 0.014, z + s * (ROAD / 2 + 1.9));
    for (const x of [-58, -44, -34, -17, -10.5, 10.5, 17, 34, 44, 58]) for (const s of [-1, 1]) {
      if (roll() < 0.85) tree(parts, x + roll() - 0.5, z + s * (ROAD / 2 + 0.95), roll);
    }
    for (const x of [-50, -28, -13, 13, 28, 50]) for (const s of [-1, 1]) lampPost(parts, x, z + s * (ROAD / 2 + 0.55), -s);
    for (const x of [-24.5, 24.5]) for (const s of [-1, 1]) bench(parts, x, z + s * (ROAD / 2 + 1.1), 0);
  }
  // Gardens behind the buildings.
  for (const { z } of plan.streets) for (const s of [-1, 1]) for (let x = 11; x < 72; x += 5.5) for (const side of [-1, 1]) {
    if (roll() < 0.62) tree(parts, side * (x + roll() * 2), z + s * (ROAD / 2 + PAVEMENT + HOUSE.d + 2.2 + roll() * 1.6), roll);
  }
  return { group: parts.bake(), posts: parts.posts };
}

/** Plain buildings around the town, so it stands in a city and not in a void. The ones in front can be left out when you look in from above. */
export function buildSkyline(plan: TownPlan): { back: T.Group; front: T.Group } {
  if (look().land === 'story') return { back: mountains(plan), front: new T.Group() };
  const back = new Parts();
  const front = new Parts();
  const roll = dice(97);
  const { skyline: names } = look();
  const block = (x: number, z: number): void => {
    const parts = z > plan.z1 ? front : back;
    const tall = 9 + roll() * 26;
    const w = 14 + roll() * 9; const d = 13 + roll() * 7;
    parts.box(names[Math.floor(roll() * names.length)]!, w, tall, d, x, 0, z);
    for (let y = 1.2; y < tall - 2; y += 3.4) for (const s of [-1, 1]) {
      parts.box('cityRooms', w * 0.86, 2, 0.5, x, y, z + (s * d) / 2).box('cityRooms', 0.5, 2, d * 0.82, x + (s * w) / 2, y, z);
    }
  };
  for (const { z } of plan.streets) for (const s of [-1, 1]) for (const side of [-1, 1]) for (let x = 82; x < 210; x += 25) block(side * x, z + s * 20);
  for (const z of [plan.z0 - 16, plan.z1 + 16]) for (let x = 19; x < 150; x += 25) { block(x, z); block(-x, z); }
  for (const z of [plan.z0 - 48, plan.z1 + 48]) for (let x = 19; x < 150; x += 29) { block(x, z); block(-x, z); }
  return { back: back.bake(false), front: front.bake(false) };
}
