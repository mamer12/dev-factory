import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import { FOLK, type Folk } from '../folk.ts';
import { bodyFor, loadBody } from './cast.ts';
import type { Figure } from './figure.ts';
import { foodShape } from './food.ts';
import { HOST } from './lobby.ts';
import { look } from './looks.ts';
import { ball, lump, type Piece, SOFT } from './lump.ts';
import { ME, type Me } from './me.ts';
import { Person } from './person.ts';
import { CART, PAVEMENT, type Point, ROAD, type TownPlan } from './plan.ts';
import { dice, hash } from './random.ts';
import { type Beat, Stroll } from './stroll.ts';
import { Toy } from './toy.ts';
import { groundAt } from './land.ts';

const REACH = 3;
const FACING = 0.55;
/** Further away nobody would see them move. */
const SEEN = 55;
const SEEN_FROM_ABOVE = 110;
const NEAREST = 9.5;
const FARTHEST = 40;
const TALL = 1.75;
/** Clothes that say what they do. */
const DRESSED: Readonly<Record<string, Partial<Me>>> = {
  seller: { outfit: '#d1553e', trousers: '#33415c' }, gardener: { outfit: '#4f8a4c', trousers: '#5a4634' }, carrier: { outfit: '#2f5fb8', trousers: '#23262e', hat: 'cap' },
  visitor: { outfit: '#e9a23b', trousers: '#c9b48c', glasses: true }, watch: { outfit: '#3d3f63', trousers: '#23262e' },
};

/** A tea cart with a striped roof. Its open side looks to -x. */
function cart(): T.Mesh {
  const { w, d } = CART;
  const box = (bw: number, h: number, bd: number, x: number, y: number, z: number): T.BufferGeometry => new T.BoxGeometry(bw, h, bd).translate(x, y + h / 2, z);
  const plate = (x: number, z: number): Piece => [new T.CylinderGeometry(0.13, 0.1, 0.02, 24).translate(x, 0.97, z), '#fffaf0'];
  const at = (g: T.BufferGeometry, x: number, y: number, z: number): T.BufferGeometry => g.translate(x, y, z);
  const stripes = 7;
  const pieces: Piece[] = [
    [box(w * 0.86, 0.5, d * 0.94, 0, 0.36, 0), '#a86a3c'], [box(w, 0.06, d, 0, 0.9, 0), '#7c4a29'], [box(0.04, 0.4, d * 0.86, -w * 0.43, 0.41, 0), '#c98a52'],
    ...[-1, 1].flatMap((s): Piece[] => [
      [new T.TorusGeometry(0.29, 0.035, 10, 28).translate(0.08, 0.32, s * d * 0.5), '#5a3a26'], [new T.CylinderGeometry(0.05, 0.05, 0.08, 14).rotateX(Math.PI / 2).translate(0.08, 0.32, s * d * 0.5), '#5a3a26'],
      ...[0, 1, 2].map((i): Piece => [new T.BoxGeometry(0.03, 0.56, 0.03).rotateZ((i * Math.PI) / 3).translate(0.08, 0.32, s * d * 0.5), '#8a5a3c']),
      ...[-1, 1].map((e): Piece => [box(0.045, 1.2, 0.045, e * w * 0.45, 0.94, s * d * 0.46), '#7c4a29']),
    ]),
    ...Array.from({ length: stripes }, (_, i): Piece => [new T.BoxGeometry(w * 1.42, 0.035, (d * 1.12) / stripes).rotateZ(0.34).translate(-0.06, 2.3, ((i + 0.5) / stripes - 0.5) * d * 1.12), i % 2 ? '#fff4dc' : '#d8503f']),
    ...Array.from({ length: stripes }, (_, i): Piece => [new T.CylinderGeometry((d * 0.56) / stripes, (d * 0.56) / stripes, 0.03, 18, 1, false, Math.PI, Math.PI).rotateZ(Math.PI / 2).translate(-0.68, 2.08, ((i + 0.5) / stripes - 0.5) * d * 1.12), i % 2 ? '#fff4dc' : '#d8503f']),
    [ball(0.13, 0.16, 1.07, 0.62, 1, 0.85, 1), '#c9a24a'], [new T.CylinderGeometry(0.05, 0.06, 0.04, 16).translate(0.16, 1.19, 0.62), '#c9a24a'], [ball(0.018, 0.16, 1.225, 0.62), '#5a3a26'], [new T.CylinderGeometry(0.014, 0.022, 0.14, 10).rotateZ(0.9).translate(0.02, 1.1, 0.62), '#c9a24a'],
    [ball(0.12, -0.36, 1.72, -d * 0.4, 1, 1.25, 1), '#ffe2a0'], [new T.CylinderGeometry(0.05, 0.05, 0.02, 14).translate(-0.36, 1.87, -d * 0.4), '#5a3a26'],
    plate(-0.2, 0.2), plate(-0.2, -0.16), plate(-0.2, -0.52),
  ];
  const food = [at(foodShape('bread'), -0.24, 0.985, 0.23), at(foodShape('bread'), -0.15, 0.985, 0.16), at(foodShape('rice').rotateY(-Math.PI / 2 + 0.3), -0.26, 0.985, -0.1), at(foodShape('rice').rotateY(-Math.PI / 2 - 0.25), -0.16, 0.985, -0.21), at(foodShape('ice'), -0.2, 1.045, -0.52)];
  const mesh = new T.Mesh(lump(...pieces), SOFT);
  mesh.add(...food.map((g) => new T.Mesh(g, SOFT)));
  mesh.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  return mesh;
}

interface Local { folk: Folk; mind: Stroll; figure: Figure | null }

/** The people who live in town, and the tea cart. */
export class Townsfolk {
  readonly group = new T.Group();
  readonly #cart = cart();
  readonly #all: Local[];
  #talking: string | null = null;
  #gone = false;

  constructor(plan: TownPlan, readonly onArrive: () => void) {
    const side = ROAD / 2 + PAVEMENT * 0.6;
    const end = Math.min(FARTHEST, plan.x1 - 4);
    const beats: Beat[] = [[-1, -1], [1, 1], [-1, 1], [1, -1]].map(([sx, sz]) => ({ x0: sx! < 0 ? -end : NEAREST, x1: sx! < 0 ? -NEAREST : end, z: sz! * side }));
    this.#cart.position.set(CART.x, groundAt(plan, CART), CART.z);
    this.group.add(this.#cart);
    this.#all = FOLK.map((folk, i) => {
      const roll = dice(hash(folk.id));
      return { folk, mind: folk.sells ? new Stroll(null, roll, { x: CART.x + CART.w / 2 + 0.42, z: CART.z + 0.1 }, -Math.PI / 2) : new Stroll(beats[(i - 1) % beats.length]!, roll), figure: null };
    });
    void this.#dress();
  }

  async #dress(): Promise<void> {
    const taken = new Set<string>();
    for (const local of this.#all) {
      const { folk, mind } = local;
      const agent: Agent = { ...HOST, id: `folk.${folk.id}`, name: folk.who, role: '' };
      const spot = { ...mind.at, yaw: mind.yaw, use: 'stand', out: mind.at } as const;
      const wears: Me = { ...ME, ...DRESSED[folk.id] };
      try {
        if (look().people === 'toy') local.figure = new Toy(agent, spot, wears);
        else {
          const name = bodyFor(agent, taken);
          taken.add(name);
          const body = await loadBody(name);
          if (this.#gone) return;
          const person = new Person(agent, body, spot);
          person.wear({ ...wears, outfit: '' }, name); // a colour would dye them from collar to shoes
          local.figure = person;
        }
        this.group.add(local.figure.root);
        this.onArrive();
      } catch (error) { console.error('[townsfolk]', error); }
    }
  }

  /** Whom you talk to now. Asking the same one again makes them speak again. */
  talk(id: string | null): void { this.#talking = id; this.#all.find((l) => l.folk.id === id)?.mind.speak(); }

  where(id: string): Point | null { return this.#all.find((l) => l.folk.id === id)?.mind.at ?? null; }

  far(id: string, from: Point): number { const l = this.#all.find((a) => a.folk.id === id); return l ? Math.hypot(l.mind.at.x - from.x, l.mind.at.z - from.z) : Infinity; }

  /** Who is in front of you. */
  near(at: Point, ahead: Point): Folk | null {
    const flat = Math.hypot(ahead.x, ahead.z) || 1;
    const isAhead = ({ mind }: Local, far: number): boolean => ((mind.at.x - at.x) * ahead.x + (mind.at.z - at.z) * ahead.z) / (far * flat || 1) > FACING;
    return this.#all.map((l) => ({ l, far: this.far(l.folk.id, at) })).filter(({ l, far }) => far < REACH && isAhead(l, far)).toSorted((a, b) => a.far - b.far)[0]?.l.folk ?? null;
  }

  /** Someone under the pointer, and where to stand to talk to them. The cart counts as its seller. */
  under(ray: T.Ray, from: Point): { id: string; at: Point } | null {
    const hit = new T.Vector3();
    const box = (x: number, y: number, z: number, w: number, d: number, tall: number): number => (ray.intersectBox(new T.Box3(new T.Vector3(x - w / 2, y, z - d / 2), new T.Vector3(x + w / 2, y + tall, z + d / 2)), hit) ? hit.distanceTo(ray.origin) : Infinity);
    const best = this.#all.map(({ folk, mind }) => ({ folk, mind, far: Math.min(box(mind.at.x, 0, mind.at.z, 0.7, 0.7, TALL), folk.sells ? box(CART.x, 0, CART.z, CART.w, CART.d, 2.2) : Infinity) })).toSorted((a, b) => a.far - b.far)[0];
    if (!best || best.far === Infinity) return null;
    return { id: best.folk.id, at: this.beside(best.folk.id, from)! };
  }

  /** Where to stand for a talk: in front of the cart, or an arm's length from someone walking. */
  beside(id: string, from: Point): Point | null {
    const who = this.#all.find((l) => l.folk.id === id);
    if (!who) return null;
    if (who.folk.sells) return { x: CART.x - CART.w / 2 - 1.15, z: CART.z };
    const { x, z } = who.mind.at;
    const way = Math.hypot(from.x - x, from.z - z) || 1;
    return { x: x + ((from.x - x) / way) * 1.6, z: z + ((from.z - z) / way) * 1.6 };
  }

  /** `you` is where you stand in the street, or null. */
  update(dt: number, you: Point | null, eye: T.Vector3, isAbove: boolean, ground: (at: Point) => number): void {
    for (const { folk, mind, figure } of this.#all) {
      if (dt > 0) mind.update(dt, you, folk.id === this.#talking);
      if (!figure) continue;
      figure.root.visible = Math.hypot(mind.at.x - eye.x, mind.at.z - eye.z) < (isAbove ? SEEN_FROM_ABOVE : SEEN);
      if (!figure.root.visible) continue;
      figure.root.position.set(mind.at.x, ground(mind.at), mind.at.z);
      figure.root.rotation.y = mind.yaw;
      if (dt > 0) figure.steer(dt, mind.act, mind.speed);
    }
  }

  shade(add: (x: number, z: number, w: number, d: number) => void): void {
    add(CART.x, CART.z, CART.w * 1.9, CART.d * 1.35);
    for (const { mind, figure } of this.#all) if (figure?.root.visible) add(mind.at.x, mind.at.z, 0.85, 0.85);
  }

  dispose(): void {
    this.#gone = true;
    this.#all.forEach(({ figure }) => figure?.dispose());
    this.#cart.traverse((o) => { if (o instanceof T.Mesh) o.geometry.dispose(); });
    this.group.removeFromParent();
  }
}
