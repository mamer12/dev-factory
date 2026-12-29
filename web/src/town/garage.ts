import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Act } from './cast.ts';
import { BIKE, CAR, Drive, type Model } from './drive.ts';
import { look } from './looks.ts';
import { ball, lump, type Piece, SHINY } from './lump.ts';
import { HOUSE, type Point, ROAD, toWorld, type TownPlan, worldYaw } from './plan.ts';
import { step } from './walk.ts';
import type { Walker } from './walker.ts';

/** How your body sits on it. `lift` is above the usual chair. */
export interface Seat { act: Act; lift: number; heading: number; lean: number; steps: number }

const DARK = '#2b2f42';
const PAINTS = { story: ['#c94f39', '#4c678f', '#dda64b', '#5f8f8a'], city: ['#ff7d68', '#25bfae', '#ffc843', '#5590ff'] } as const;
const UP = new T.Vector3(0, 1, 0);
type Spot3 = readonly [number, number, number];
function bar(a: Spot3, b: Spot3, r: number): T.BufferGeometry {
  const [from, to] = [new T.Vector3(...a), new T.Vector3(...b)];
  const way = to.clone().sub(from);
  return new T.CylinderGeometry(r, r, way.length(), 10).applyQuaternion(new T.Quaternion().setFromUnitVectors(UP, way.clone().normalize())).translate(...from.add(to).multiplyScalar(0.5).toArray());
}
const soft = (w: number, h: number, d: number, x: number, y: number, z: number, r: number): T.BufferGeometry => new RoundedBoxGeometry(w, h, d, 4, r).translate(x, y, z);
const wheel = (r: number, wide: number, spokes: boolean): T.BufferGeometry => lump(
  [new T.TorusGeometry(r - wide / 2, wide / 2, 10, 30).rotateY(Math.PI / 2), DARK],
  ...(spokes ? [0, 1, 2, 3].map((i): Piece => [new T.CylinderGeometry(0.006, 0.006, r * 1.9, 5).rotateX((i * Math.PI) / 4), '#d9dbe2']) : [[new T.CylinderGeometry(r * 0.62, r * 0.62, wide * 0.7, 20).rotateZ(Math.PI / 2), '#f3ead6'] as Piece]),
  [new T.CylinderGeometry(0.035, 0.035, wide * 1.2, 12).rotateZ(Math.PI / 2), '#d9dbe2'],
);

const BIKE_WHEEL = 0.34;
const CAR_WHEEL = 0.31;

/** Something to ride. It looks to +z, like everyone in town. */
class Vehicle {
  readonly root = new T.Group();
  readonly #wheels: readonly T.Object3D[];
  /** What turns when you steer. */
  readonly #front: T.Group = new T.Group();
  #lean = 0;

  constructor(readonly id: string, readonly model: Model, paint: string, at: Point, public heading: number) {
    this.root.position.set(at.x, 0, at.z);
    this.root.rotation.order = 'YXZ';
    this.#wheels = model.id === 'bike' ? this.#bike(paint) : this.#car(paint);
    this.root.traverse((o) => { if (o instanceof T.Mesh) o.receiveShadow = true; });
  }

  #mesh(g: T.BufferGeometry): T.Mesh { return new T.Mesh(g, SHINY); }

  #bike(paint: string): T.Object3D[] {
    const [back, crank, seat, neck] = [[0, BIKE_WHEEL, -0.52], [0, 0.32, -0.08], [0, 0.8, -0.24], [0, 0.82, 0.36]] as const;
    this.root.add(this.#mesh(lump([bar(back, crank, 0.017), paint], [bar(back, seat, 0.015), paint], [bar(crank, seat, 0.021), paint], [bar(crank, neck, 0.025), paint], [bar([0, 0.72, -0.21], [0, 0.76, 0.34], 0.021), paint],
      [ball(0.11, 0, 0.86, -0.27, 0.85, 0.35, 1.25), '#6b4a35'], [new T.TorusGeometry(0.085, 0.012, 8, 24).rotateY(Math.PI / 2).translate(0.03, 0.32, -0.08), '#d9dbe2'],
      [soft(0.2, 0.02, 0.32, 0, 0.72, -0.56, 0.008), paint])));
    // The fork, the handlebar, a basket and a lamp turn together.
    this.#front.position.set(0, 0, 0.36);
    this.#front.add(this.#mesh(lump([bar([0.055, BIKE_WHEEL, 0.16], [0, 0.72, 0.02], 0.014), paint], [bar([-0.055, BIKE_WHEEL, 0.16], [0, 0.72, 0.02], 0.014), paint], [bar([0, 0.7, 0.02], [0, 1.02, -0.03], 0.018), '#d9dbe2'],
      [bar([-0.27, 1.03, -0.1], [0.27, 1.03, -0.1], 0.014), '#d9dbe2'], [bar([-0.3, 1.03, -0.1], [-0.19, 1.03, -0.1], 0.021), '#6b4a35'], [bar([0.19, 1.03, -0.1], [0.3, 1.03, -0.1], 0.021), '#6b4a35'],
      [soft(0.32, 0.2, 0.22, 0, 0.87, 0.2, 0.03), '#c69a5f'], [ball(0.045, 0, 0.72, 0.13), '#fff6cf'])));
    const [rear, fore] = [this.#mesh(wheel(BIKE_WHEEL, 0.045, true)), this.#mesh(wheel(BIKE_WHEEL, 0.045, true))];
    rear.position.set(0, BIKE_WHEEL, -0.52);
    fore.position.set(0, BIKE_WHEEL, 0.16);
    this.#front.add(fore);
    this.root.add(rear, this.#front);
    return [rear, fore];
  }

  /** A small open car, so you can see who drives it. */
  #car(paint: string): T.Object3D[] {
    this.root.add(this.#mesh(lump([soft(1.42, 0.42, 3, 0, 0.5, 0, 0.18), paint], [soft(1.32, 0.34, 1.1, 0, 0.76, 0.86, 0.15), paint], [soft(1.32, 0.3, 0.62, 0, 0.75, -1.1, 0.13), paint],
      [soft(0.14, 0.3, 1.3, 0.62, 0.76, -0.2, 0.06), paint], [soft(0.14, 0.3, 1.3, -0.62, 0.76, -0.2, 0.06), paint],
      [soft(1.06, 0.12, 0.6, 0, 0.7, -0.35, 0.05), '#8a5a3c'], [soft(1.06, 0.55, 0.14, 0, 0.98, -0.7, 0.06), '#8a5a3c'],
      [bar([-0.6, 0.88, 0.42], [-0.55, 1.26, 0.24], 0.018), '#d9dbe2'], [bar([0.6, 0.88, 0.42], [0.55, 1.26, 0.24], 0.018), '#d9dbe2'], [bar([-0.55, 1.26, 0.24], [0.55, 1.26, 0.24], 0.018), '#d9dbe2'],
      ...[-0.45, 0.45].flatMap((x): Piece[] => [[ball(0.12, x, 0.74, 1.4, 1, 1, 0.5), '#fff6cf'], [ball(0.07, x, 0.66, -1.48, 1, 1, 0.5), '#e8434f']]),
      [soft(1.36, 0.1, 0.12, 0, 0.38, 1.5, 0.04), '#d9dbe2'], [soft(1.36, 0.1, 0.12, 0, 0.38, -1.5, 0.04), '#d9dbe2'])));
    const hold = this.#mesh(lump([new T.TorusGeometry(0.17, 0.018, 8, 26), DARK], [new T.CylinderGeometry(0.014, 0.014, 0.3, 6).rotateZ(Math.PI / 2), DARK], [new T.CylinderGeometry(0.02, 0.02, 0.3, 8).rotateX(Math.PI / 2).translate(0, 0, 0.15), DARK]));
    hold.rotation.x = 0.45;
    this.#front.position.set(0, 1.02, 0.12);
    this.#front.add(hold);
    this.root.add(this.#front);
    return [-0.95, 0.95].flatMap((z) => [-0.66, 0.66].map((x) => {
      const w = this.#mesh(wheel(CAR_WHEEL, 0.17, false));
      w.position.set(x, CAR_WHEEL, z);
      w.rotation.order = 'YXZ';
      w.userData.steers = z > 0;
      this.root.add(w);
      return w;
    }));
  }

  /** Moves with you on it. */
  go(dt: number, at: Point, height: number, drive: Drive, isCalm: boolean): void {
    const isBike = this.model.id === 'bike';
    this.heading = drive.heading;
    const pace = drive.speed / this.model.top;
    const lean = isCalm ? 0 : -drive.steer * Math.min(1, Math.abs(pace) * 1.5) * (isBike ? 0.24 : -0.035);
    this.#lean += (lean - this.#lean) * (1 - Math.exp(-7 * dt));
    this.root.position.set(at.x, height, at.z);
    this.root.rotation.set(0, this.heading, this.#lean);
    if (isBike) this.#front.rotation.y = drive.steer * 0.5; else this.#front.rotation.z = -drive.steer * 1.4;
    const spin = (drive.speed * dt) / (isBike ? BIKE_WHEEL : CAR_WHEEL);
    for (const w of this.#wheels) { w.rotation.x += spin; if (w.userData.steers) w.rotation.y = drive.steer * 0.45; }
  }
  get lean(): number { return this.#lean; }

  /** Left somewhere. A bike rests on its stand. */
  park(height: number): void {
    this.#lean = this.model.id === 'bike' ? 0.1 : 0;
    this.root.position.y = height;
    this.root.rotation.set(0, this.heading, this.#lean);
    this.#front.rotation.y = this.model.id === 'bike' ? 0.35 : 0;
  }

  dispose(): void { this.root.removeFromParent(); this.root.traverse((o) => { if (o instanceof T.Mesh) o.geometry.dispose(); }); }
}

const REACH = { bike: 1.9, car: 2.5 } as const;
/** How far to the side you get off. */
const BESIDE = { bike: 0.85, car: 1.6 } as const;
const EVERY = 3;
const MOST_AT_DOORS = 4;

/** Where bikes and the car stand when the town is built. The first bike and the car are close to where you begin. */
function places(plan: TownPlan): { model: Model; at: Point; heading: number }[] {
  const doors = plan.houses.filter((h) => h.index % EVERY === 0).slice(0, MOST_AT_DOORS);
  return [
    { model: BIKE, at: { x: -6.4, z: ROAD / 2 - 0.6 }, heading: -Math.PI / 2 },
    { model: CAR, at: { x: -2.6, z: -ROAD / 2 - 4.6 }, heading: Math.PI },
    ...doors.map((h) => ({ model: BIKE, at: toWorld(h, { x: 3.6, z: HOUSE.d / 2 + 1.5 }), heading: worldYaw(h, 1.25) })),
  ];
}

/** Everything in town that you can ride, and what you are riding now. */
export class Garage {
  readonly group = new T.Group();
  readonly #all: readonly Vehicle[];
  #mine: Vehicle | null = null;

  constructor(plan: TownPlan, ground: (at: Point) => number) {
    const paints = PAINTS[look().land];
    this.#all = places(plan).map(({ model, at, heading }, i) => new Vehicle(`ride.${i}`, model, paints[i % paints.length]!, at, heading));
    for (const v of this.#all) { v.park(ground(v.root.position)); this.group.add(v.root); }
  }

  get riding(): boolean { return this.#mine !== null; }

  /** What the button says, for the one in front of you or the one you are on. */
  near(at: Point, ahead: Point): { id: string; label: string; isRiding?: true } | null {
    if (this.#mine) return { isRiding: true, id: this.#mine.id, label: this.#mine.model.id === 'bike' ? 'Get off the bike' : 'Get out of the car' };
    const far = (v: Vehicle): number => Math.hypot(v.root.position.x - at.x, v.root.position.z - at.z);
    const isAhead = (v: Vehicle): boolean => far(v) < 0.9 || (v.root.position.x - at.x) * ahead.x + (v.root.position.z - at.z) * ahead.z > far(v) * 0.3;
    const best = this.#all.filter((v) => far(v) < REACH[v.model.id] && isAhead(v)).toSorted((a, b) => far(a) - far(b))[0];
    return best ? { id: best.id, label: best.model.id === 'bike' ? 'Ride the bike' : 'Drive the car' } : null;
  }

  /** Something to ride under the pointer, and where it stands. */
  under(ray: T.Ray): { id: string; at: Point } | null {
    const hit = new T.Vector3();
    const found = this.#all.filter((v) => v !== this.#mine).flatMap((v) => {
      const { x, y, z } = v.root.position;
      const [r, tall] = v.model.id === 'bike' ? [0.6, 1.1] : [1.3, 1.3];
      return ray.intersectBox(new T.Box3(new T.Vector3(x - r, y, z - r), new T.Vector3(x + r, y + tall, z + r)), hit) ? [{ v, far: hit.distanceTo(ray.origin) }] : [];
    }).toSorted((a, b) => a.far - b.far)[0];
    return found ? { id: found.v.id, at: { x: found.v.root.position.x, z: found.v.root.position.z } } : null;
  }

  /** Where to stand to get on. */
  beside(id: string): Point | null {
    const v = this.#all.find((r) => r.id === id);
    return v ? this.#side(v, 1) : null;
  }
  #side(v: Vehicle, s: 1 | -1): Point {
    const { x, z } = v.root.position;
    const far = BESIDE[v.model.id] * s;
    return { x: x + Math.cos(v.heading) * far, z: z - Math.sin(v.heading) * far };
  }

  mount(id: string, walker: Walker): void {
    const v = this.#all.find((r) => r.id === id);
    if (!v || this.#mine) return;
    const { x, z } = v.root.position;
    walker.put({ x, z, house: null, floor: 0 }, v.heading);
    walker.drive = new Drive(v.model, v.heading);
    this.#mine = v;
  }

  /** You get off to the left, or to the right if there is a wall. */
  leave(walker: Walker, plan: TownPlan): void {
    const v = this.#mine;
    if (!v) return;
    this.#mine = null;
    walker.drive = null;
    v.park(walker.height);
    const { at } = walker;
    const [left, right] = ([1, -1] as const).map((s) => { const to = this.#side(v, s); return step(plan, { ...at, house: null, floor: 0 }, { x: to.x - at.x, z: to.z - at.z }); });
    const gone = (p: Point): number => Math.hypot(p.x - at.x, p.z - at.z);
    const best = left!.house || gone(left!) < BESIDE[v.model.id] * 0.8 ? right! : left!;
    walker.put(best.house ? { ...at } : best, walker.yaw, walker.pitch);
  }

  /** After you were moved. Someone who was sent elsewhere is not on it any more. */
  update(dt: number, walker: Walker): Seat | null {
    const v = this.#mine;
    if (!v) return null;
    const { drive } = walker;
    if (!drive) { this.#mine = null; v.park(v.root.position.y); return null; }
    v.go(dt, walker.at, walker.height + walker.air, drive, walker.isCalm);
    const isBike = v.model.id === 'bike';
    return { act: isBike ? 'ride' : 'drive', lift: isBike ? 0.33 : 0.16, heading: v.heading, lean: v.lean, steps: isBike ? Math.min(1.15, Math.abs(drive.speed) * 0.3) : 0 };
  }

  /** Soft shadows on the ground, because the real ones are only drawn when the town changes. */
  shade(add: (x: number, z: number, w: number, d: number) => void): void {
    for (const { root: { position: p }, model, heading } of this.#all) {
      if (model.id === 'bike') { add(p.x, p.z, 0.75 + Math.abs(Math.sin(heading)) * 0.9, 0.75 + Math.abs(Math.cos(heading)) * 0.9); continue; }
      for (const s of [-0.8, 0, 0.8]) add(p.x + Math.sin(heading) * s, p.z + Math.cos(heading) * s, 2.3, 2.3);
    }
  }

  dispose(): void { this.#all.forEach((v) => v.dispose()); this.group.removeFromParent(); }
}
