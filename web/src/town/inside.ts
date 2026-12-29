import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import { CEILING_LOW, CHAIRS, COUNTER, DESK, DESKS, DOCK_SPOTS, DOOR, GLASS, HOUSE, type House, LIFT, LOW_TABLE, SOFA, STOREY, TABLE, WALL_THICK } from './plan.ts';
import { floorOf, type Theme, themeOf } from './themes.ts';
import { whiteboard } from './whiteboard.ts';
import { FACES, holesOf } from './outside.ts';
import { furnish, parcelsOn, shelfSign } from './lobby.ts';
import { discard, Parts } from './parts.ts';
import { dice } from './random.ts';
import { artTexture, material, type MaterialName, screenTexture, signTexture } from './textures.ts';

export const CEILING = CEILING_LOW;
const SEAT = 0.47;
const FRONT = DOOR.w / 2;

export interface Floor {
  group: T.Group;
  /** Taken off when you look in from above. */
  ceiling: T.Group;
  /** One per desk. Bright while someone works there. */
  screens: T.Mesh[];
  /** How many parcels stand on the shelf. Only in a lobby. */
  parcels: (n: number) => void;
  /** Writes the whiteboard. Only on a project's floor. */
  board: (agents: readonly Agent[]) => void;
  dispose: () => void;
}

function officeChair(p: Parts, x: number, z: number, yaw: number, skin: MaterialName): void {
  const back = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + yaw;
    p.box('blackPlastic', 0.05, 0.04, 0.3, x + Math.sin(a) * 0.15, 0.06, z + Math.cos(a) * 0.15, a).tube('blackPlastic', 0.03, 0.05, x + Math.sin(a) * 0.29, 0, z + Math.cos(a) * 0.29);
  }
  p.tube('metal', 0.03, SEAT - 0.14, x, 0.07, z).soft(skin, 0.5, 0.09, 0.48, x, SEAT - 0.09, z, yaw, 0.04);
  p.soft(skin, 0.46, 0.56, 0.07, x + back.x * 0.27, SEAT + 0.1, z + back.z * 0.27, yaw, 0.035).box('blackPlastic', 0.06, 0.34, 0.04, x + back.x * 0.32, SEAT - 0.12, z + back.z * 0.32, yaw);
}

function plant(p: Parts, x: number, z: number, tall: number, roll: () => number): void {
  p.tube('terracotta', 0.17, 0.36, x, 0, z, 0.22, 18).tube('bark', 0.2, 0.02, x, 0.33, z);
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4;
    const lean = 0.25 + (i / 15) * 0.75;
    const long = tall * (1 - lean * 0.35) * (0.8 + roll() * 0.3);
    const leaf = new T.SphereGeometry(1, 7, 5).scale(0.055, long / 2, 0.012).translate(0, long / 2, 0).rotateX(lean).rotateY(a);
    p.add(i % 3 ? 'leaves' : 'leavesDark', leaf, x, 0.34, z);
  }
}

function desk(p: Parts, x: number, z: number, roll: () => number, look: Theme): void {
  p.soft('deskWood', DESK.w, 0.035, DESK.d, x, DESK.h - 0.035, z, 0, 0.012);
  for (const s of [-1, 1]) {
    p.box('blackMetal', 0.05, DESK.h - 0.06, 0.05, x + s * (DESK.w / 2 - 0.09), 0.02, z).box('blackMetal', 0.06, 0.025, DESK.d - 0.06, x + s * (DESK.w / 2 - 0.09), 0, z);
  }
  p.box('blackMetal', DESK.w - 0.2, 0.04, 0.05, x, DESK.h - 0.09, z);
  // The person looks towards the front, so the screen's back is what a visitor sees.
  p.soft('blackPlastic', 0.62, 0.37, 0.022, x, DESK.h + 0.13, z + 0.2, 0, 0.01).box('metal', 0.05, 0.2, 0.03, x, DESK.h, z + 0.225).box('metal', 0.22, 0.012, 0.17, x, DESK.h, z + 0.22);
  p.soft('whitePlastic', 0.42, 0.018, 0.13, x, DESK.h, z - 0.12, 0, 0.008).soft('whitePlastic', 0.06, 0.025, 0.1, x + 0.31, DESK.h, z - 0.12, 0, 0.012);
  const cup = roll() < 0.5 ? -1 : 1;
  p.tube(roll() < 0.4 ? 'ceramic' : look.wall, 0.036, 0.09, x + cup * 0.52, DESK.h, z - 0.05, 0.04, 16);
  if (roll() < 0.6) p.box('whitePaint', 0.21, 0.025 + roll() * 0.05, 0.3, x - cup * 0.6, DESK.h, z + 0.05, (roll() - 0.5) * 0.4);
  if (roll() < 0.35) p.tube('terracotta', 0.045, 0.08, x + cup * 0.68, DESK.h, z + 0.22, 0.055).add('leaves', new T.IcosahedronGeometry(0.08, 1), x + cup * 0.68, DESK.h + 0.14, z + 0.22);
  if (roll() < 0.4) p.tube('blackMetal', 0.07, 0.015, x - cup * 0.68, DESK.h, z + 0.24).tube('blackMetal', 0.009, 0.36, x - cup * 0.68, DESK.h, z + 0.24).add('blackMetal', new T.ConeGeometry(0.075, 0.1, 16, 1), x - cup * 0.63, DESK.h + 0.36, z + 0.22);
  p.soft('blackMetal', 0.4, 0.55, 0.5, x - DESK.w / 2 + 0.32, 0.02, z + 0.1, 0, 0.015);
  officeChair(p, x, z - 0.72, 0, look.second);
}

function armchair(p: Parts, x: number, z: number, yaw: number, long: number, skin: MaterialName): void {
  const out = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const across = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  p.soft(skin, long, 0.24, 0.82, x, 0.12, z, yaw, 0.06);
  const seats = Math.max(1, Math.round((long - 0.3) / 0.8));
  const wide = (long - 0.36) / seats;
  for (let i = 0; i < seats; i++) {
    const o = (i - (seats - 1) / 2) * wide;
    p.soft(skin, wide - 0.02, 0.16, 0.62, x + across.x * o + out.x * 0.09, 0.32, z + across.z * o + out.z * 0.09, yaw, 0.07);
    p.soft(skin, wide - 0.04, 0.42, 0.16, x + across.x * o - out.x * 0.27, 0.44, z + across.z * o - out.z * 0.27, yaw, 0.07);
  }
  p.soft(skin, long, 0.72, 0.14, x - out.x * 0.38, 0.12, z - out.z * 0.38, yaw, 0.06);
  for (const s of [-1, 1]) p.soft(skin, 0.17, 0.5, 0.82, x + across.x * s * (long / 2 - 0.085), 0.12, z + across.z * s * (long / 2 - 0.085), yaw, 0.06);
  for (const s of [-1, 1]) for (const d of [-0.3, 0.3]) p.tube('deskWood', 0.025, 0.13, x + across.x * s * (long / 2 - 0.1) + out.x * d, 0, z + across.z * s * (long / 2 - 0.1) + out.z * d);
}

function lounge(p: Parts, roll: () => number, look: Theme): void {
  p.box(look.second, 4.9, 0.014, 3.9, 8.1, 0, SOFA.z);
  armchair(p, SOFA.x, SOFA.z, -Math.PI / 2, SOFA.long, look.cloth);
  for (const c of CHAIRS) armchair(p, c.x, c.z, Math.PI / 2, 0.86, 'leather');
  p.soft('deskWood', 0.62, 0.04, 1.2, LOW_TABLE.x, 0.36, LOW_TABLE.z, 0, 0.015);
  for (const s of [-1, 1]) for (const d of [-1, 1]) p.box('blackMetal', 0.03, 0.36, 0.03, LOW_TABLE.x + s * 0.25, 0, LOW_TABLE.z + d * 0.53);
  p.box('whitePaint', 0.21, 0.012, 0.28, LOW_TABLE.x - 0.08, 0.4, LOW_TABLE.z + 0.25, 0.3).tube('ceramic', 0.038, 0.06, LOW_TABLE.x + 0.12, 0.4, LOW_TABLE.z - 0.25);
  plant(p, 10.2, 4.9, 1.25, roll);
}

function kitchen(p: Parts): void {
  const { x, z, long } = COUNTER;
  p.box('whitePaint', 0.6, 0.86, long, x + 0.03, 0.06, z).box('blackPlastic', 0.5, 0.06, long, x + 0.05, 0, z).box('deskWood', 0.66, 0.04, long + 0.04, x, 0.92, z);
  for (let i = 1; i < 4; i++) p.box('blackPlastic', 0.006, 0.8, 0.008, x - 0.273, 0.1, z - long / 2 + (i * long) / 4);
  p.soft('blackMetal', 0.36, 0.38, 0.3, x + 0.05, 0.96, z + 0.75, 0, 0.02).box('metal', 0.2, 0.02, 0.26, x - 0.14, 0.98, z + 0.75).tube('metal', 0.02, 0.07, x - 0.13, 1.17, z + 0.75);
  p.tube('metal', 0.075, 0.2, x, 0.96, z + 0.25, 0.055, 18).add('blackPlastic', new T.TorusGeometry(0.06, 0.012, 8, 16), x - 0.09, 1.07, z + 0.25);
  for (let i = 0; i < 4; i++) p.tube('ceramic', 0.036, 0.09, x + 0.08 - (i % 2) * 0.12, 0.96, z - 0.2 - i * 0.09, 0.04, 14);
  p.box('deskWood', 0.28, 0.035, long, 10.55, 1.62, z).box('metal', 0.3, 0.02, 0.4, x, 0.955, z - 0.95);
  for (const [bx, bz] of [[-0.07, -0.08], [0.06, 0.02], [-0.03, 0.12]] as const) p.add('deskWood', new T.SphereGeometry(0.062, 18, 10).scale(1, 0.42, 1), x + bx, 1, z - 0.95 + bz);
  for (let i = 0; i < 6; i++) p.tube(i % 2 ? 'terracotta' : 'ceramic', 0.045, 0.13 + (i % 3) * 0.03, 10.52, 1.655, z - 0.9 + i * 0.3);
}

function diningTable(p: Parts): void {
  p.soft('deskWood', TABLE.w, 0.045, TABLE.d, TABLE.x, 0.7, TABLE.z, 0, 0.02);
  for (const s of [-1, 1]) for (const d of [-1, 1]) p.box('blackMetal', 0.05, 0.7, 0.05, TABLE.x + s * (TABLE.w / 2 - 0.12), 0, TABLE.z + d * (TABLE.d / 2 - 0.1));
  p.tube('ceramic', 0.16, 0.05, TABLE.x, 0.745, TABLE.z, 0.2, 24);
  for (let i = 0; i < 5; i++) p.add(i % 2 ? 'terracotta' : 'yellowPaint', new T.SphereGeometry(0.045, 12, 9), TABLE.x + Math.cos(i * 1.3) * 0.08, 0.82, TABLE.z + Math.sin(i * 1.3) * 0.08);
  for (const x of [-0.65, 0.65]) for (const s of [-1, 1]) officeChair(p, TABLE.x + x, TABLE.z + s * 0.85, s < 0 ? 0 : Math.PI, 'leather');
}

function lift(p: Parts): void {
  const { x, z, size } = LIFT;
  const front = z + size / 2;
  p.box('concrete', size, CEILING, size, x, 0, z);
  p.box('metal', 1.36, 2.28, 0.05, x, 0, front + 0.01).box('blackMetal', 1.2, 2.2, 0.03, x, 0, front + 0.035);
  for (const s of [-1, 1]) p.box('metal', 0.575, 2.16, 0.03, x + s * 0.297, 0.01, front + 0.05);
  p.box('blackPlastic', 0.09, 0.2, 0.03, x - 0.88, 1.05, front + 0.015).tube('signal', 0.018, 0.02, x - 0.88, 1.13, front + 0.03).box('blackPlastic', 0.34, 0.13, 0.03, x, 2.36, front + 0.015);
}

const GLASS_TALL = 2.35;
/** The managers' glass office, a rug for the team leads and charging pads for the bots. */
function zones(p: Parts, look: Theme): void {
  for (const g of GLASS) {
    const [x, z, w, d] = [(g.x0 + g.x1) / 2, (g.z0 + g.z1) / 2, g.x1 - g.x0, g.z1 - g.z0];
    const wide = w > d;
    p.box('glass', wide ? w : 0.03, GLASS_TALL, wide ? 0.03 : d, x, 0, z);
    for (const y of [0, GLASS_TALL]) p.box('blackMetal', wide ? w : 0.07, 0.07, wide ? 0.07 : d, x, y, z);
    const long = wide ? w : d;
    const bars = Math.max(1, Math.round(long / 1.3));
    for (let i = 0; i <= bars; i++) { const o = -long / 2 + (long * i) / bars; p.box('blackMetal', 0.06, GLASS_TALL, 0.06, wide ? x + o : x, 0, wide ? z : z + o); }
  }
  p.box(look.cloth, 10.9, 0.014, 3.3, -5.15, 0.004, -5.95);
  p.box(look.second, 2.5, 0.014, 8.7, 1.8, 0.004, -2.95);
  p.box('blackMetal', 4.4, 0.09, 0.12, 6.1, 0.9, -HOUSE.d / 2 + WALL_THICK + 0.1);
  for (const d of DOCK_SPOTS) p.tube('blackPlastic', 0.36, 0.03, d.x, 0.004, d.z, 0.33, 28).add('signal', new T.TorusGeometry(0.3, 0.012, 6, 36).rotateX(Math.PI / 2), d.x, 0.04, d.z);
}

/** Inner faces of the walls, floor finish and skirting. */
function room(p: Parts, floor: number, finish: MaterialName, look: Theme): void {
  const { w, d } = HOUSE;
  p.ground(finish, w - WALL_THICK * 2, d - WALL_THICK * 2, 0, 0.012, 0);
  for (const face of FACES) {
    const holes = holesOf(face.side, floor);
    const inset = WALL_THICK + 0.012;
    // Seen from inside, left and right swap.
    p.wall(face.side === 'back' ? look.wall : 'plaster', face.w - WALL_THICK * 2, CEILING, 0, holes.map((o) => ({ ...o, x: -o.x })), face.x - Math.sin(face.yaw) * inset, 0, face.z - Math.cos(face.yaw) * inset, face.yaw + Math.PI);
    const door = face.side === 'front' && floor === 0;
    for (const s of door ? [-1, 1] : [0]) {
      const long = door ? (face.w - WALL_THICK * 2) / 2 - FRONT : face.w - WALL_THICK * 2;
      const at = s * (FRONT + long / 2);
      p.box('whitePaint', long, 0.09, 0.02, face.x - Math.sin(face.yaw) * (inset + 0.01) + Math.cos(face.yaw) * at, 0.01, face.z - Math.cos(face.yaw) * (inset + 0.01) - Math.sin(face.yaw) * at, face.yaw);
    }
    for (const o of holes) {
      if (o.y === 0) continue;
      const dir = { x: Math.sin(face.yaw), z: Math.cos(face.yaw) };
      p.box('whitePaint', o.w + 0.08, 0.03, 0.2, face.x + dir.z * o.x - dir.x * 0.33, o.y - 0.03, face.z - dir.x * o.x - dir.z * 0.33, face.yaw);
    }
  }
}

function lid(): T.Group {
  const p = new Parts();
  p.add('ceiling', new T.PlaneGeometry(HOUSE.w - 0.6, HOUSE.d - 0.6).rotateX(Math.PI / 2), 0, CEILING, 0);
  for (const x of [-8, -4, 0, 4, 8]) for (const z of [-5, -1.6, 1.8, 5.2]) if (!(x === 8 && z === -5)) p.box('panel', 1.2, 0.02, 0.32, x, CEILING - 0.015, z);
  return p.bake(false);
}

function poster(seed: number, look: Theme, x: number): T.Group {
  const group = new T.Group();
  const art = new T.Mesh(new T.PlaneGeometry(0.9, 1.2), new T.MeshStandardMaterial({ map: artTexture(seed, look.art), roughness: 0.8 }));
  art.userData.own = true;
  art.position.z = 0.022;
  const frame = new T.Mesh(new T.BoxGeometry(0.98, 1.28, 0.03), material('deskWood'));
  group.add(frame, art);
  group.position.set(x, 1.62, -HOUSE.d / 2 + WALL_THICK + 0.035);
  return group;
}

function picture(text: string, w: number, h: number, x: number, y: number, z: number, yaw: number): T.Mesh {
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map: signTexture(text, '#fffaf0', null, 1024, Math.round((1024 * h) / w)), transparent: true, roughness: 0.7 }));
  mesh.userData.own = true;
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  return mesh;
}

/** Painted on the floor, so you know whose corner it is from above and on foot. */
const WRITING = [['Managers', 2.7, -5.15, -4.62], ['Team leads', 2.3, 1.8, 1.75], ['Staff', 1.6, -4.4, 1.85], ['Bots', 1.4, 6.1, -3.2]] as const;
function written(text: string, wide: number, x: number, z: number): T.Mesh {
  const high = 0.5;
  const mesh = new T.Mesh(new T.PlaneGeometry(wide, high).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ map: signTexture(text, '#2a3040', null, 512, Math.round((512 * high) / wide)), transparent: true, opacity: 0.85, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  mesh.userData.own = true;
  mesh.position.set(x, 0.024, z);
  return mesh;
}

const SCREEN = new T.PlaneGeometry(0.59, 0.34);
const LIT = [3, 8, 15, 21].map((seed) => new T.MeshBasicMaterial({ map: screenTexture(seed), color: '#d5d9de' }));
const OFF = new T.MeshStandardMaterial({ color: '#0c0e11', roughness: 0.18 });
export const lightScreen = (screen: T.Mesh, i: number, on: boolean): void => { screen.material = on ? LIT[i % LIT.length]! : OFF; };

/** Everything you can see once you are on a floor. Built only while someone looks at it. */
export function buildFloor(h: House, floor: number, title: string): Floor {
  const storey = h.storeys[floor]!;
  const roll = dice(h.index * 131 + floor * 17 + 5);
  const p = new Parts();
  const lobby = storey.kind === 'lobby';
  const look = themeOf(h, floor);
  room(p, floor, floorOf(storey, floor), look);
  lounge(p, roll, look);
  if (h.storeys.length > 1) lift(p);
  if (lobby) {
    furnish(p);
    for (const x of [-10, -1.8]) plant(p, x, -6.9, 1.5, roll);
    plant(p, 3.2, 7, 1.4, roll);
  } else {
    DESKS.forEach((at) => desk(p, at.x, at.z, roll, look));
    kitchen(p);
    diningTable(p);
    zones(p, look);
    plant(p, -10.1, 7, 1.4, roll);
  }
  const group = p.bake(false);
  group.position.y = floor * STOREY;
  group.add(picture(title, 5, 0.6, -1.4, 2.62, -HOUSE.d / 2 + WALL_THICK + 0.03, 0), ...(lobby ? [-8.6, -7.4] : [-8.6, -7.4, 2.05, 3.25]).map((x, i) => poster(h.index * 3 + floor + i, look, x)));
  if (lobby) group.add(shelfSign());
  else group.add(...WRITING.map(([text, wide, x, z]) => written(text, wide, x, z)));
  const ceiling = lid();
  group.add(ceiling);
  const screens = lobby ? [] : DESKS.map((at, i) => {
    const mesh = new T.Mesh(SCREEN, OFF);
    mesh.position.set(at.x, DESK.h + 0.315, at.z + 0.187);
    mesh.rotation.y = Math.PI;
    lightScreen(mesh, i, false);
    group.add(mesh);
    return mesh;
  });
  return { group, ceiling, screens, parcels: lobby ? parcelsOn(group) : () => {}, board: lobby ? () => {} : whiteboard(group), dispose: () => { screens.forEach((s) => s.removeFromParent()); discard(group); } };
}

/** Soft dark patches under feet and furniture. They do most of what makes things stand on the floor. */
export class Shade {
  readonly mesh: T.InstancedMesh;
  readonly #m = new T.Matrix4();
  #n = 0;

  constructor(readonly most = 200) {
    const el = document.createElement('canvas');
    el.width = el.height = 64;
    const c = el.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, '#000000a0'); g.addColorStop(0.55, '#00000050'); g.addColorStop(1, '#00000000');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    this.mesh = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: new T.CanvasTexture(el), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), most);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  clear(): void { this.#n = 0; }
  add(x: number, y: number, z: number, w: number, d: number): void {
    if (this.#n >= this.most) return;
    this.mesh.setMatrixAt(this.#n++, this.#m.makeScale(w, 1, d).setPosition(x, y, z));
  }
  dispose(): void { this.mesh.geometry.dispose(); const m = this.mesh.material as T.MeshBasicMaterial; m.map?.dispose(); m.dispose(); this.mesh.dispose(); }
  done(): void { this.mesh.count = this.#n; this.mesh.instanceMatrix.needsUpdate = true; }
}

export const FURNITURE_SHADE: readonly (readonly [number, number, number, number])[] = [
  ...DESKS.map((d) => [d.x, d.z - 0.2, 2.3, 1.9] as const), [SOFA.x, SOFA.z, 1.6, 3.4], ...CHAIRS.map((c) => [c.x, c.z, 1.4, 1.4] as const),
  [LOW_TABLE.x, LOW_TABLE.z, 1.1, 1.8], [COUNTER.x, COUNTER.z, 1.2, 3.2], [TABLE.x, TABLE.z, 3.4, 2.6],
];
