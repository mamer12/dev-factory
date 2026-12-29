import * as T from 'three';
import { type Box, DOOR, HOUSE, type House, KERB, PAVEMENT, ROAD, STOREY, type TownPlan } from './plan.ts';
import { Blossoms, cherry } from './blossoms.ts';
import { look } from './looks.ts';
import { Parts } from './parts.ts';
import { dice } from './random.ts';
import { type MaterialName, signTexture } from './textures.ts';

/** The calm town: timber and paper houses with tiled roofs, a stone path, old trees and mountains in the mist. Same plan as the city. */

const EAVE = 1.7;
const ROOF_RISE = 3.3;
const SKIRT = { out: 1.15, rise: 0.75 } as const;
/** Metres in which the rows of tiles repeat. */
const TILES = 1.1;
const GRID = { along: 28, up: 8 } as const;

/** One side of a roof that hangs through like a tent and lifts at the corners. `inner` is where it ends on top. */
interface Flat { w: number; d: number }
function slope(half: Flat, inner: Flat, rise: number, side: 0 | 1 | 2 | 3, y: number, isUnder: boolean): T.BufferGeometry {
  const g = new T.PlaneGeometry(1, 1, GRID.along, GRID.up);
  const at = g.attributes.position as T.BufferAttribute;
  const uv = g.attributes.uv as T.BufferAttribute;
  const isLong = side % 2 === 0;
  const sign = side < 2 ? 1 : -1;
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i) * 2;
    const t = at.getY(i) + 0.5;
    const [long, deep] = isLong ? [half.w, half.d] : [half.d, half.w];
    const [topLong, topDeep] = isLong ? [inner.w, inner.d] : [inner.d, inner.w];
    const a = T.MathUtils.lerp(long, topLong, t) * u;
    const b = T.MathUtils.lerp(deep, topDeep, t) * sign;
    uv.setXY(i, a / TILES, (t * Math.hypot(deep - topDeep, rise)) / TILES);
    const h = rise * (0.35 * t + 0.65 * t * t) + 0.55 * Math.abs(u) ** 5 * (1 - t) ** 2;
    at.setXYZ(i, isLong ? a : b, y + h - (isUnder ? 0.1 : 0), isLong ? b : a);
  }
  // Seen from above or, for the wooden underside, from the street.
  const up = (isLong ? sign > 0 : sign < 0) !== isUnder;
  if (!up) { const index = g.index!; for (let i = 0; i < index.count; i += 3) { const a = index.getX(i); index.setX(i, index.getX(i + 1)); index.setX(i + 1, a); } }
  g.computeVertexNormals();
  return g;
}

/** A whole hanging roof: tiles or metal on top, dark wood below. */
export function hip(parts: Parts, half: Flat, inner: Flat, rise: number, y: number, name: MaterialName = 'roofTile'): void {
  for (const side of [0, 1, 2, 3] as const) parts.add(name, slope(half, inner, rise, side, y, false), 0, 0, 0, 0, true).add('bark', slope(half, inner, rise, side, y, true));
}
const eaves = (out: number): Flat => ({ w: HOUSE.w / 2 + out, d: HOUSE.d / 2 + out });

export function storyRoof(h: House): T.Group {
  const parts = new Parts();
  const top = h.storeys.length * STOREY;
  const ridge = (HOUSE.w - HOUSE.d) / 2 + 1.6;
  hip(parts, eaves(EAVE), { w: ridge, d: 0 }, ROOF_RISE, top - 0.1);
  const y = top - 0.1 + ROOF_RISE;
  parts.soft('roofTile', ridge * 2 + 0.7, 0.42, 0.5, 0, y - 0.12, 0, 0, 0.12);
  for (const s of [-1, 1]) parts.soft('roofTile', 0.34, 0.85, 0.42, s * (ridge + 0.32), y - 0.1, 0, 0, 0.14);
  return parts.bake();
}

/** Posts and beams on the plaster, and a small roof between two storeys. */
export function timber(parts: Parts, floor: number): void {
  const y = floor * STOREY;
  const [w, d] = [HOUSE.w / 2, HOUSE.d / 2];
  const front = floor === 0 ? [-w + 0.1, -5.5, -1.3, 1.3, 5.5, w - 0.1] : [-w + 0.1, -7.04, -3.52, 0, 3.52, 7.04, w - 0.1];
  for (const x of front) parts.box('bark', 0.2, STOREY, 0.12, x, y, d + 0.05);
  for (const x of [-w + 0.1, -w / 2, 0, w / 2, w - 0.1]) parts.box('bark', 0.2, STOREY, 0.12, x, y, -d - 0.05);
  for (const s of [-1, 1]) {
    for (const z of [-d + 0.1, -3.6, 0, 3.6, d - 0.1]) parts.box('bark', 0.12, STOREY, 0.2, s * (w + 0.05), y, z);
    parts.box('bark', 0.14, 0.2, HOUSE.d, s * (w + 0.05), y + STOREY - 0.32, 0).box('bark', HOUSE.w, 0.2, 0.14, 0, y + STOREY - 0.32, s * (d + 0.05));
  }
  if (floor > 0) hip(parts, eaves(SKIRT.out), { w: w + 0.02, d: d + 0.02 }, SKIRT.rise, y - 0.55);
}

export function paperLamp(parts: Parts, x: number, y: number, z: number, r = 0.2): void {
  parts.add('lamp', new T.SphereGeometry(r, 18, 14).scale(1, 1.3, 1), x, y, z);
  for (const s of [-1, 1]) parts.tube('blackMetal', r * 0.45, 0.05, x, y + s * r * 1.28 - 0.025, z);
}

/** A split curtain in the door, two paper lamps, and the name on a wooden board. */
export function storyEntrance(name: string, index: number): T.Group {
  const parts = new Parts();
  const front = HOUSE.d / 2;
  const cloth = (['clothCoral', 'clothBlue', 'clothTeal', 'clothPlum'] as const)[index % 4]!;
  for (let i = 0; i < 4; i++) parts.box(cloth, DOOR.w / 4 - 0.04, 0.72, 0.02, (i - 1.5) * (DOOR.w / 4), DOOR.h - 0.72, front + 0.12);
  parts.box('bark', DOOR.w + 0.5, 0.08, 0.08, 0, DOOR.h, front + 0.12);
  for (const x of [-1.75, 1.75]) paperLamp(parts, x, 2.15, front + 0.42);
  for (const x of [-1.75, 1.75]) parts.box('bark', 0.05, 0.05, 0.42, x, 2.42, front + 0.22);
  for (const x of [-10.2, 10.2]) stone(parts, x, front + 0.5, 0.42);
  const group = parts.bake();
  const board = new T.Mesh(new T.PlaneGeometry(4.6, 0.56), new T.MeshStandardMaterial({ map: signTexture(name, '#f6e8cf', '#4a332a', 1024, 125), roughness: 0.8 }));
  board.userData.own = true;
  board.position.set(0, DOOR.h + 0.5, front + 0.14);
  return group.add(board);
}

export const stone = (parts: Parts, x: number, z: number, r: number, y = 0): void => { parts.add('oldStone', new T.IcosahedronGeometry(r, 1).scale(1.25, 0.62, 0.95), x, y + r * 0.3, z); };
const rock = (parts: Parts, x: number, z: number, r: number): void => { stone(parts, x, z, r); parts.post(x, z, r * 1.5); };

/** Where something stands, the ground is a little darker. */
export const darker = (parts: Parts, x: number, y: number, z: number, r: number): void => { parts.add('contact', new T.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), x, y + 0.02, z, 0, true); };

/** Flat pads of green on a crooked trunk. */
export function pine(parts: Parts, x: number, y: number, z: number, roll: () => number, size = 1): void {
  const lean = (roll() - 0.5) * 0.5;
  const tall = (2.3 + roll()) * size;
  parts.add('bark', new T.CylinderGeometry(0.11 * size, 0.2 * size, tall, 9).translate(0, tall / 2, 0).rotateZ(lean * 0.6), x, y - 0.05, z);
  const [tx, ty] = [x - Math.sin(lean * 0.6) * tall, y + Math.cos(lean * 0.6) * tall];
  parts.add('bark', new T.CylinderGeometry(0.06 * size, 0.11 * size, 1.5 * size, 8).translate(0, 0.75 * size, 0).rotateZ(-lean - 0.35), tx, ty - 0.1, z);
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + roll();
    const out = (0.25 + roll() * 0.95) * (1 - i * 0.13) * size;
    parts.add(i % 2 ? 'leaves' : 'leavesDark', new T.SphereGeometry((0.85 + roll() * 0.45) * size, 16, 10).scale(1, 0.34, 1), tx + 0.3 * size + Math.cos(a) * out, ty + (0.1 + i * 0.52) * size, z + Math.sin(a) * out);
  }
}
function oldTree(parts: Parts, blossoms: Blossoms, x: number, z: number, roll: () => number): void {
  parts.post(x, z, 0.36);
  if (roll() < 0.58) cherry(parts, blossoms, x, KERB, z, roll); else pine(parts, x, KERB, z, roll);
}

/** A lamp on a wooden post, with its light on the path at night. */
function lampPost(parts: Parts, x: number, z: number, toRoad: number): void {
  parts.post(x, z, 0.2);
  parts.box('bark', 0.13, 2.7, 0.13, x, KERB, z).box('bark', 0.09, 0.09, 0.7, x, KERB + 2.5, z + toRoad * 0.3);
  paperLamp(parts, x, KERB + 2.12, z + toRoad * 0.52, 0.21);
  if (look().night) parts.add('pool', new T.PlaneGeometry(7, 7).rotateX(-Math.PI / 2), x, KERB + 0.03, z + toRoad * 0.9, 0, true);
}

/** The wooden gate where the path leaves town. */
function gate(parts: Parts, z: number): void {
  const reach = ROAD / 2 + 0.9;
  for (const s of [-1, 1]) parts.post(s * reach, z, 1);
  for (const s of [-1, 1]) parts.tube('clothCoral', 0.42, 8, s * reach, 0, z, 0.34, 20).tube('blackMetal', 0.52, 0.7, s * reach, 0, z, 0.5, 20);
  parts.soft('clothCoral', reach * 2 + 1.4, 0.5, 0.42, 0, 6.1, z).soft('clothCoral', reach * 2 + 3.6, 0.62, 0.6, 0, 7.8, z).soft('roofTile', reach * 2 + 4.2, 0.3, 0.9, 0, 8.4, z).box('clothCoral', 0.5, 1.3, 0.3, 0, 6.5, z);
}

export function storyStreets(plan: TownPlan): { group: T.Group; posts: Box[] } {
  const parts = new Parts();
  const blossoms = new Blossoms();
  const roll = dice(41);
  const far = 200;
  const midZ = (plan.z0 + plan.z1) / 2;
  parts.ground('grass', 1600, 1600, 0, -0.06, midZ).ground('asphalt', ROAD, far + midZ - plan.z0 + 5.2, 0, 0.004, (far + midZ + plan.z0 - 5.2) / 2);
  const edge = ROAD / 2 + PAVEMENT / 2;
  for (const { z } of plan.streets) {
    parts.ground('asphalt', far * 2, ROAD, 0, 0, z);
    for (const side of [-1, 1]) for (const s of [-1, 1]) {
      const long = far - ROAD / 2;
      parts.box('paving', long, KERB, PAVEMENT, side * (ROAD / 2 + long / 2), 0, z + s * edge);
    }
    // Large stepping stones across, where a city has stripes.
    for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) parts.tube('concrete', 0.62, 0.05, s * (ROAD / 2 + 1.9) + (roll() - 0.5) * 0.3, 0, z + i * 1.5, 0.58, 18).tube('concrete', 0.62, 0.05, i * 1.5, 0, z + s * (ROAD / 2 + 1.9), 0.58, 18);
    for (const x of [-58, -44, -34, -17, -10.5, 10.5, 17, 34, 44, 58]) for (const s of [-1, 1]) if (roll() < 0.62) oldTree(parts, blossoms, x + roll() - 0.5, z + s * (ROAD / 2 + 0.95), roll);
    for (const x of [-50, -28, -13, 13, 28, 50]) for (const s of [-1, 1]) lampPost(parts, x, z + s * (ROAD / 2 + 0.55), -s);
    for (const x of [-24.5, 24.5]) for (const s of [-1, 1]) {
      parts.post(x, z + s * (ROAD / 2 + 1.1), 1.9, 0.6);
      for (const o of [-0.17, 0.02, 0.21]) parts.box('deskWood', 1.9, 0.07, 0.17, x, KERB + 0.4, z + s * (ROAD / 2 + 1.1) + o);
      for (const k of [-0.7, 0.7]) parts.box('bark', 0.12, 0.4, 0.5, x + k, KERB, z + s * (ROAD / 2 + 1.1));
    }
  }
  for (const { z } of plan.streets) for (const s of [-1, 1]) for (let x = 11; x < 76; x += 6.5) for (const side of [-1, 1]) {
    const back = z + s * (ROAD / 2 + PAVEMENT + HOUSE.d + 2.8 + roll() * 1.4);
    if (roll() < 0.55) oldTree(parts, blossoms, side * (x + roll() * 2), back, roll); else if (roll() < 0.5) rock(parts, side * (x + roll() * 3), back, 0.5 + roll() * 0.8);
  }
  // Lonely trees and stones further out, so the fields are not empty.
  for (let i = 0; i < 46; i++) {
    const [x, z] = [(roll() - 0.5) * 230, plan.z0 + roll() * (plan.z1 - plan.z0 + 60)];
    const isFree = Math.abs(x) > ROAD && plan.streets.every((s) => Math.abs(z - s.z) > ROAD / 2 + PAVEMENT + HOUSE.d + 6);
    if (isFree) { if (roll() < 0.6) oldTree(parts, blossoms, x, z, roll); else rock(parts, x, z, 0.6 + roll() * 1.3); }
  }
  gate(parts, plan.z0 - 5);
  gate(parts, plan.z1 + 5);
  const group = parts.bake();
  const petals = blossoms.bake(roll);
  if (petals) group.add(petals);
  return { group, posts: parts.posts };
}

const RANGES = [{ r: 175, low: 12, tall: 20, wave: 3, mist: 0.62 }, { r: 260, low: 26, tall: 38, wave: 2.2, mist: 0.76 }, { r: 380, low: 46, tall: 74, wave: 1.6, mist: 0.88 }] as const;
const STEPS = 220;
/** The town these mountains were drawn for reached this far from its middle. */
const NEAR_TOWN = 28;

/** Paints the mountains in the colour of the air. */
export function mistOver(ranges: T.Group, haze: T.Color, rock: T.Color): void {
  for (const ring of ranges.children as T.Mesh[]) {
    const paint = ring.geometry.attributes.color as T.BufferAttribute;
    const peak = rock.clone().lerp(haze, ring.userData.mist as number);
    for (let i = 0; i < paint.count; i++) { const c = i % 2 ? peak : haze; paint.setXYZ(i, c.r, c.g, c.b); }
    paint.needsUpdate = true;
  }
}
export const ROCK = { day: '#5f7f86', night: '#26305a' } as const;

/** Mountains one behind the other. The further away, the more they are mist. */
export function mountains(plan: TownPlan): T.Group {
  const group = new T.Group();
  const roll = dice(131);
  const { haze, night } = look();
  const north = plan.garden?.z0 ?? plan.z0;
  // A longer town pushes them further away, and further away they are taller.
  const size = 1 + Math.max(0, (plan.z1 - north) / 2 - NEAR_TOWN) / RANGES[0].r;
  for (const { r, low, tall, wave, mist: part } of RANGES) {
    const shift = [roll() * 6, roll() * 6, roll() * 6, roll() * 6];
    // Whole waves around the ring, so it closes without a step.
    const high = (a: number): number => low + tall * Math.max(0, 0.45 * Math.sin(a * Math.round(wave * 2) + shift[0]!) + 0.33 * Math.sin(a * Math.round(wave * 4) + shift[1]!) + 0.16 * Math.sin(a * Math.round(wave * 9) + shift[2]!) + 0.05 * Math.sin(a * 41 + shift[3]!));
    const at: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= STEPS; i++) {
      const a = (i / STEPS) * Math.PI * 2;
      for (const y of [-2, high(a)]) at.push(Math.cos(a) * r, y, Math.sin(a) * r);
      if (i < STEPS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(at, 3)).setAttribute('color', new T.Float32BufferAttribute(new Float32Array(at.length), 3)).setIndex(index);
    const ring = new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false, toneMapped: look().bloom > 0 }));
    ring.userData = { own: true, mist: part };
    ring.position.set(0, 0, (north + plan.z1) / 2);
    ring.scale.setScalar(size);
    group.add(ring);
  }
  mistOver(group, new T.Color(haze.color), new T.Color(night ? ROCK.night : ROCK.day));
  return group;
}
