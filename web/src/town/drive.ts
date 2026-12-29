import { HOUSE, type Point, type TownPlan } from './plan.ts';
import { pushOut } from './walk.ts';

/** How something you ride behaves. Metres and seconds. */
export interface Model {
  id: 'bike' | 'car';
  top: number; push: number; brake: number;
  /** How quickly it slows down by itself. */
  roll: number;
  back: number;
  /** Radians a second at full steer. */
  turn: number;
  /** Half its width, so it keeps off the walls. */
  body: number;
}
export const BIKE: Model = { id: 'bike', top: 7.5, push: 4.5, brake: 9, roll: 1.6, back: 1.2, turn: 2.5, body: 0.5 };
export const CAR: Model = { id: 'car', top: 12.5, push: 5.5, brake: 13, roll: 2.4, back: 3, turn: 1.75, body: 1.15 };

const ARRIVED = 1.3;
const GIVE_UP_SECONDS = 1.2;
/** Below this it turns less, because something that stands still cannot turn. */
const FULL_STEER_AT = 2.5;
const CREEP = 0.45;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

/** You look where you want to go, and what you ride follows as fast as it can turn. */
export class Drive {
  /** Metres a second. Below zero is backwards. */
  speed = 0;
  /** Where the front wheel points, from -1 to 1. */
  steer = 0;
  /** Somewhere to go by itself, after a click. */
  aim: Point | null = null;
  #stuck = 0;

  constructor(readonly model: Model, public heading: number) {}

  /** `throttle` is -1 to 1, `look` is the way you look. Gives back where you are now. */
  update(dt: number, throttle: number, look: number, at: Point, plan: TownPlan): Point {
    const { model } = this;
    const to = this.aim && { x: this.aim.x - at.x, z: this.aim.z - at.z };
    const far = to ? Math.hypot(to.x, to.z) : 0;
    if (to && far < ARRIVED) this.aim = null;
    const isGoing = this.aim !== null;
    const off = wrap((isGoing ? Math.atan2(to!.x, to!.z) : look) - this.heading);
    const grip = Math.max(isGoing || throttle ? CREEP : 0, Math.min(1, Math.abs(this.speed) / FULL_STEER_AT));
    this.heading = wrap(this.heading + clamp(off, model.turn * grip * dt));
    this.steer += (clamp(off * 1.6, 1) - this.steer) * (1 - Math.exp(-9 * dt));

    // Into a sharp turn it slows down, or it would drive in circles around the place.
    const bend = Math.max(0.16, Math.cos(off));
    const goal = isGoing ? Math.min(model.top * 0.75, far * 1.3 + 0.5) * bend : throttle > 0 ? model.top * throttle * bend : throttle < 0 ? -model.back : 0;
    const isSlowing = Math.abs(goal) < Math.abs(this.speed) || goal * this.speed < 0;
    const rate = !isSlowing ? model.push : throttle === 0 && !isGoing ? model.roll : model.brake;
    this.speed += clamp(goal - this.speed, rate * dt);

    const next = { x: at.x + Math.sin(this.heading) * this.speed * dt, z: at.z + Math.cos(this.heading) * this.speed * dt };
    // Nobody rides into a house, so the whole house is a wall, its open door too.
    const walls = plan.houses.map((h) => ({ x0: h.x - HOUSE.w / 2, x1: h.x + HOUSE.w / 2, z0: h.z - HOUSE.d / 2, z1: h.z + HOUSE.d / 2 })).concat(plan.stands);
    const free = pushOut(next, walls, model.body);
    const now = { x: Math.max(plan.x0, Math.min(plan.x1, free.x)), z: Math.max(plan.z0, Math.min(plan.z1, free.z)) };
    if (dt > 0) {
      const real = Math.hypot(now.x - at.x, now.z - at.z) / dt;
      if (Math.abs(this.speed) > 0.5 && real < Math.abs(this.speed) * 0.9) this.speed = Math.sign(this.speed) * Math.max(0.4, real);
      this.#stuck = isGoing && real < 0.2 ? this.#stuck + dt : 0;
      if (this.#stuck > GIVE_UP_SECONDS) { this.aim = null; this.#stuck = 0; }
    }
    return now;
  }
}
