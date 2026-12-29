import type { Act } from './cast.ts';
import type { Point } from './plan.ts';

/** The piece of pavement someone walks up and down. */
export interface Beat { x0: number; x1: number; z: number }

const WALK = 1.05;
const TURN = 3.4;
const NOTICES = 3.6;
const WAVES_SECONDS = 2.6;
const GREET_AGAIN_SECONDS = 50;
const SPEAKS_SECONDS = 3.2;
/** They stop rather than walk into you. */
const POLITE = 1.25;
const NEAREST_GOAL = 4;
const PAUSES: readonly Act[] = ['stand', 'look', 'phone', 'read', 'look'];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** What someone in the street has in mind. No pictures in here. */
export class Stroll {
  at: Point;
  yaw: number;
  speed = 0;
  act: Act = 'stand';
  #goal: Point | null = null;
  #time = 0;
  #until: number;
  #greeted = -GREET_AGAIN_SECONDS;
  #spoke = -SPEAKS_SECONDS;

  /** Without a beat they stay where they are, looking to `yaw`. */
  constructor(readonly beat: Beat | null, readonly roll: () => number, at?: Point, readonly home = 0) {
    this.at = at ?? { x: beat!.x0 + roll() * (beat!.x1 - beat!.x0), z: beat!.z };
    this.yaw = beat ? (roll() < 0.5 ? 1 : -1) * (Math.PI / 2) : home;
    this.#until = roll() * 4;
  }

  /** They have just been asked something. */
  speak(): void { this.#spoke = this.#time; }

  #choose(): void {
    if (this.#goal || !this.beat || this.roll() < 0.18) {
      this.#goal = null;
      this.act = PAUSES[Math.floor(this.roll() * PAUSES.length)]!;
      this.#until = this.#time + 4 + this.roll() * 8;
      return;
    }
    const { x0, x1, z } = this.beat;
    const x = x0 + this.roll() * (x1 - x0);
    this.#goal = { x: Math.abs(x - this.at.x) < NEAREST_GOAL ? (this.at.x > (x0 + x1) / 2 ? x0 : x1) : x, z: z + (this.roll() - 0.5) };
    this.#until = Infinity;
  }

  /** `you` is where you stand in the street, or null. */
  update(dt: number, you: Point | null, isTalking: boolean): void {
    this.#time += dt;
    const away = you ? Math.hypot(you.x - this.at.x, you.z - this.at.z) : Infinity;
    if (away < NOTICES && this.#time - this.#greeted > GREET_AGAIN_SECONDS) this.#greeted = this.#time;
    const isGreeting = this.#time - this.#greeted < WAVES_SECONDS;
    const minds = you !== null && (isTalking || isGreeting);
    if (!minds && this.#time > this.#until) this.#choose();
    const goal = minds ? null : this.#goal;
    const [dx, dz] = goal ? [goal.x - this.at.x, goal.z - this.at.z] : [0, 0];
    const far = Math.hypot(dx, dz);
    const face = minds ? Math.atan2(you.x - this.at.x, you.z - this.at.z) : goal ? Math.atan2(dx, dz) : this.beat ? this.yaw : this.home;
    const off = wrap(face - this.yaw);
    this.yaw = wrap(this.yaw + Math.max(-TURN * dt, Math.min(TURN * dt, off * Math.min(1, dt * 6))));
    const isBlocked = away < POLITE && Math.cos(Math.atan2(you!.x - this.at.x, you!.z - this.at.z) - this.yaw) > 0.3;
    const want = goal && !isBlocked ? Math.min(WALK, 0.25 + far) * Math.max(0.1, Math.cos(off)) : 0;
    this.speed += (want - this.speed) * (1 - Math.exp(-6 * dt));
    if (this.speed > 0.02) this.at = { x: this.at.x + Math.sin(this.yaw) * this.speed * dt, z: this.at.z + Math.cos(this.yaw) * this.speed * dt };
    if (goal && far < 0.35) this.#choose();
    if (isTalking) this.act = this.#time - this.#spoke < SPEAKS_SECONDS ? 'talk' : 'stand';
    else if (isGreeting) this.act = 'wave';
    else if (this.speed > 0.2) this.act = 'walk';
    else if (this.act === 'walk' || this.act === 'wave' || this.act === 'talk') this.act = 'stand';
  }
}
