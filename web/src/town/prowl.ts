import { type Box, HOUSE, type Point } from './plan.ts';
import { pushOut } from './walk.ts';

const BODY = 0.24;
const STROLL = 0.5;
const TROT = 1.35;
/** Radians a second. A cat walks in curves, it does not spin on the spot. */
const TURN = 2.6;
const NOTICES = 4.2;
const BESIDE = 0.95;
/** It gets up again when you are this far away. */
const LEFT_BEHIND = 2.4;
const BORED_SECONDS = 26;
const GREET_AGAIN_SECONDS = 45;
const STUCK_SECONDS = 0.9;
const MARGIN = 0.9;

export type Mood = 'sit' | 'idle' | 'move' | 'meow';
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** What a cat has in mind: where it goes, how fast, and whether it likes you today. No pictures in here. */
export class Prowl {
  at: Point;
  yaw: number;
  speed = 0;
  mood: Mood = 'sit';
  #goal: Point | null = null;
  #time = 0;
  #until: number;
  #greeted = -GREET_AGAIN_SECONDS;
  #friendUntil = 0;
  #stuck = 0;

  constructor(readonly boxes: readonly Box[], readonly roll: () => number) {
    this.at = this.#somewhere() ?? { x: 0, z: 2.6 };
    this.yaw = roll() * 6;
    this.#until = 3 + roll() * 6;
  }

  get isFollowing(): boolean { return this.#time < this.#friendUntil; }

  /** A free spot on the floor. */
  #somewhere(): Point | null {
    for (let i = 0; i < 12; i++) {
      const p = { x: (this.roll() - 0.5) * (HOUSE.w - 2 * MARGIN), z: (this.roll() - 0.5) * (HOUSE.d - 2 * MARGIN) };
      const free = pushOut(p, this.boxes, BODY * 2);
      if (Math.hypot(free.x - p.x, free.z - p.z) < 1e-6) return p;
    }
    return null;
  }

  #settle(mood: Mood, seconds: number): void { this.mood = mood; this.#goal = null; this.#until = this.#time + seconds; }

  #choose(): void {
    const roll = this.roll();
    const goal = roll < 0.5 ? this.#somewhere() : null;
    if (goal) { this.#goal = goal; this.mood = 'move'; this.#stuck = 0; } else if (roll < 0.86) this.#settle('sit', 9 + this.roll() * 16); else this.#settle('idle', 4 + this.roll() * 4);
  }

  /** `you` is where you stand on this floor, or null. */
  update(dt: number, you: Point | null): void {
    this.#time += dt;
    const away = you ? Math.hypot(you.x - this.at.x, you.z - this.at.z) : Infinity;
    if (away > NOTICES * 2) this.#friendUntil = 0;
    if (you && away < NOTICES && this.#time - this.#greeted > GREET_AGAIN_SECONDS) {
      this.#greeted = this.#time;
      this.#settle('meow', 1.7);
      if (this.roll() < 0.7) this.#friendUntil = this.#time + BORED_SECONDS;
    } else if (you && this.isFollowing && this.mood !== 'meow') {
      if (this.mood === 'move' ? away > BESIDE : away > LEFT_BEHIND) { if (this.mood !== 'move') this.#stuck = 0; this.mood = 'move'; this.#goal = you; } else if (this.mood === 'move') this.#settle('sit', 6 + this.roll() * 6);
    } else if (this.mood !== 'move' && this.#time > this.#until) this.#choose();
    this.#step(dt, you, away);
  }

  #step(dt: number, you: Point | null, away: number): void {
    const goal = this.mood === 'move' ? this.#goal : null;
    // It sits facing you while it likes you.
    const eyes = goal ?? (you && away < NOTICES && (this.mood === 'meow' || this.isFollowing) ? you : null);
    const turn = eyes ? wrap(Math.atan2(eyes.x - this.at.x, eyes.z - this.at.z) - this.yaw) : 0;
    const most = TURN * dt * (goal ? 1 : 0.6);
    this.yaw += Math.max(-most, Math.min(most, turn * Math.min(1, dt * 5)));
    const far = goal ? Math.hypot(goal.x - this.at.x, goal.z - this.at.z) : 0;
    const top = this.isFollowing && far > 1.8 ? TROT : STROLL;
    // Slower in a sharp turn, and it slows down before it arrives.
    const want = goal ? Math.min(top, 0.12 + far * 1.4) * Math.max(0.15, Math.cos(turn)) : 0;
    this.speed += (want - this.speed) * (1 - Math.exp(-5 * dt));
    if (this.speed < 0.01) return;
    const to = { x: this.at.x + Math.sin(this.yaw) * this.speed * dt, z: this.at.z + Math.cos(this.yaw) * this.speed * dt };
    const next = pushOut(pushOut(to, this.boxes, BODY), this.boxes, BODY);
    const walked = Math.hypot(next.x - this.at.x, next.z - this.at.z);
    this.at = next;
    if (!goal) return;
    this.#stuck = walked < want * dt * 0.35 ? this.#stuck + dt : 0;
    if (this.#stuck > STUCK_SECONDS) { this.#friendUntil = 0; this.#settle('sit', 5 + this.roll() * 8); } else if (far < 0.16 && !this.isFollowing) this.#settle(this.roll() < 0.7 ? 'sit' : 'idle', 6 + this.roll() * 12);
  }
}
