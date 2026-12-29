import * as T from 'three';
import { type Place, step } from './walk.ts';
import { type Point, STOREY, type TownPlan } from './plan.ts';
import { KERB } from './plan.ts';
import { groundAt } from './land.ts';
import type { Drive } from './drive.ts';

export const EYES = 1.64;
const CAR_EYES = 1.46;
const WALK = 2.5;
const RUN = 5.2;
/** On a longer way you hurry by yourself. */
const FAR = 11;
const ARRIVED = 0.16;
const CORNER = 0.4;
/** Stuck for this long: someone moved the furniture. */
const GIVE_UP_SECONDS = 1;
/** In third person, stepping aside also turns you, so the keys alone are enough. */
const CURVE = 1.15;
/** You gather speed softly and stop a little quicker. */
const GATHER = 6;
const BRAKE = 10;
const KEY_TURN = 1.9;
const DRAG_TURN = 0.0042;
/** While you walk, the mouse steers without a button. */
const STEER_TURN = 0.0032;
/** The mouse cannot leave the picture, so near its side you keep turning. */
const EDGE = 0.07;
const EDGE_TURN = 1.5;
/** The view glides after the mouse instead of snapping to it. */
const GLIDE = 20;
const LEAP = 3.5;
const GRAVITY = 8.6;
const MOST_TILT = 1.25;
const STRIDE = 1.45;

const KEYS: Readonly<Record<string, 'forward' | 'back' | 'left' | 'right' | 'turnLeft' | 'turnRight'>> = {
  KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', KeyD: 'right', ArrowLeft: 'turnLeft', ArrowRight: 'turnRight',
};
export const isTyping = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.matches('input, textarea, select, [contenteditable]') || t.closest('dialog, [popover]') !== null);

const DO_IT = new Set(['KeyE', 'Enter']);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export interface Gaze { yaw: number; pitch: number }
/** A way to somewhere, and what happens there. */
interface Trip { way: readonly Point[]; face: Gaze | null; then: () => void; /** Someone looking around is not turned. */ turns: boolean; stuck: number }

/** You, on foot. Yaw 0 looks to +z, like everyone else in town. */
export class Walker {
  at: Place;
  yaw: number;
  pitch = -0.02;
  readonly #held = new Set<string>();
  readonly #speed = { x: 0, z: 0 };
  #height = KERB;
  #stride = 0;
  #run = false;
  /** How much the view still has to turn. */
  #owed = { yaw: 0, pitch: 0 };
  /** The right button is down: you walk to where you look. */
  #pull = false;
  /** Where the mouse is, from 0 to 1 across the picture. Null until it moves while you walk. */
  #edge: number | null = null;
  #curve = 0;
  #air = { y: 0, up: 0 };
  #drag: { x: number; y: number } | null = null;
  #trip: Trip | null = null;
  #turn: Gaze | null = null;
  /** How fast you really got ahead a moment ago, walls included. */
  #progress = 0;
  /** For people who asked for less motion: the view does not turn by itself. */
  isCalm = false;
  /** Your character is in the picture. */
  curves = false;
  /** Off while you talk to someone or look from above. */
  enabled = true;
  /** The bike or car you are on. Without one you walk. */
  drive: Drive | null = null;
  onUse: () => void = () => {};
  readonly #off: () => void;

  constructor(readonly el: HTMLElement, start: Point & { yaw: number }) {
    this.at = { x: start.x, z: start.z, house: null, floor: 0 };
    this.yaw = start.yaw;
    const stop = new AbortController();
    const { signal } = stop;
    addEventListener('keydown', (e) => {
      if (!this.enabled || this.el.closest('[inert]') || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      this.#run = e.shiftKey;
      if (DO_IT.has(e.code) && !e.repeat && !(e.code !== 'KeyE' && e.target instanceof HTMLElement && e.target.closest('button, a, summary'))) { e.preventDefault(); this.onUse(); }
      if (e.code === 'Space' && !(e.target instanceof HTMLElement && e.target.closest('button, a, summary'))) { e.preventDefault(); if (!e.repeat) this.jump(); }
      if (!KEYS[e.code]) return;
      e.preventDefault();
      if (!this.#isWalking) this.#edge = null;
      this.#held.add(e.code);
      this.#stopTrip();
    }, { signal });
    addEventListener('keyup', (e) => { this.#run = e.shiftKey; this.#held.delete(e.code); }, { signal });
    addEventListener('blur', () => { this.#held.clear(); this.#pull = false; }, { signal });
    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      this.#drag = { x: e.clientX, y: e.clientY };
      if (e.button === 2) { this.#pull = true; this.#stopTrip(); }
    }, { signal });
    el.addEventListener('pointerleave', () => { this.#edge = null; }, { signal });
    el.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    addEventListener('pointerup', () => { this.#drag = null; this.#pull = false; }, { signal });
    addEventListener('pointercancel', () => { this.#drag = null; this.#pull = false; }, { signal });
    addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      const isSteering = this.#isWalking && e.pointerType === 'mouse';
      if (isSteering && e.target === el) { const box = el.getBoundingClientRect(); this.#edge = (e.clientX - box.left) / box.width; } else this.#edge = null;
      if (!this.#drag) { if (isSteering && e.target === el) this.#look(-e.movementX * STEER_TURN, -e.movementY * STEER_TURN * 0.7); return; }
      const moved = Math.hypot(e.clientX - this.#drag.x, e.clientY - this.#drag.y);
      if (moved > 0) {
        this.#turn = null;
        if (this.#trip && moved > 1) this.#trip = { ...this.#trip, turns: false };
        this.#look((e.clientX - this.#drag.x) * DRAG_TURN, (e.clientY - this.#drag.y) * DRAG_TURN);
        this.#drag = { x: e.clientX, y: e.clientY };
      }
    }, { signal });
    this.#off = () => stop.abort();
  }

  /** Metres a second, along the ground. */
  get speed(): Readonly<{ x: number; z: number }> { return this.#speed; }
  get height(): number { return this.#height; }
  /** Where a trip ends, while one is going on. */
  get goal(): Point | null { return this.drive?.aim ?? this.#trip?.way.at(-1) ?? null; }
  /** How high you are off the ground. */
  get air(): number { return this.#air.y; }
  get #isWalking(): boolean { return this.#pull || [...this.#held].some((k) => k !== 'ArrowLeft' && k !== 'ArrowRight'); }
  jump(): void { if (this.enabled && this.drive?.model.id !== 'car' && this.#air.y === 0 && this.#air.up === 0) this.#air = { y: 0, up: LEAP }; }
  get moving(): boolean { return this.#pull || this.#air.y > 0 || this.#air.up !== 0 || Math.abs(this.#owed.yaw) + Math.abs(this.#owed.pitch) > 0.0005 || this.#held.size > 0 || this.#trip !== null || this.#turn !== null || Math.hypot(this.#speed.x, this.#speed.z) > 0.02; }

  #stopTrip(): void { this.#trip = this.#turn = null; if (this.drive) this.drive.aim = null; }

  #look(turn: number, tilt: number): void {
    this.#owed = { yaw: this.#owed.yaw + turn, pitch: this.#owed.pitch + tilt };
  }

  /** Walks somewhere by itself. Any key takes over again. */
  go(way: readonly Point[], then: () => void = () => {}, face: Gaze | null = null): void {
    this.#held.clear();
    this.#turn = null;
    this.#trip = { way, then, face, turns: true, stuck: 0 };
    this.#progress = 0;
  }

  /** Where to go in the next moment, as metres a second. */
  #onTrip(trip: Trip, dt: number): Point {
    const rest = trip.way.filter((p, i) => i > 0 || Math.hypot(p.x - this.at.x, p.z - this.at.z) > (trip.way.length > 1 ? CORNER : ARRIVED));
    const next = rest[0];
    const stuck = this.#progress < 0.15 ? trip.stuck + dt : 0;
    if (stuck > GIVE_UP_SECONDS) { this.#trip = null; return { x: 0, z: 0 }; } // not there, so nothing happens there
    if (!next) {
      this.#trip = null;
      this.#turn = trip.face;
      trip.then();
      return { x: 0, z: 0 };
    }
    this.#trip = { ...trip, way: rest, stuck };
    const [dx, dz] = [next.x - this.at.x, next.z - this.at.z];
    const far = Math.hypot(dx, dz);
    const left = rest.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - rest[i - 1]!.x, p.z - rest[i - 1]!.z) : far), 0);
    const pace = Math.min(left * 3 + 0.5, left > FAR ? RUN : WALK);
    if (trip.turns && !this.isCalm) {
      this.yaw += wrap(Math.atan2(dx, dz) - this.yaw) * (1 - Math.exp(-3.4 * dt));
      this.pitch += (-0.03 - this.pitch) * (1 - Math.exp(-1.6 * dt));
    }
    return { x: (dx / far) * pace, z: (dz / far) * pace };
  }

  turnTo(gaze: Gaze): void { this.#turn = gaze; }

  put(at: Place, yaw: number, pitch = -0.02): void {
    this.#trip = this.#turn = null;
    this.drive = null;
    this.at = at;
    this.yaw = yaw;
    this.pitch = pitch;
    this.#owed = { yaw: 0, pitch: 0 };
    this.#air = { y: 0, up: 0 };
    this.#speed.x = this.#speed.z = 0;
    this.#height = this.#ground({ streets: [] });
  }
  release(): void { this.#held.clear(); this.#pull = false; this.#trip = null; if (this.drive) this.drive.aim = null; }

  #ground(plan: Pick<TownPlan, 'streets' | 'garden'>): number { return this.at.house ? KERB + this.at.floor * STOREY : groundAt(plan, this.at); }

  #onFeet(dt: number, ahead: number, aside: number, plan: TownPlan): void {
    const pace = (this.#run ? RUN : WALK) / Math.max(1, Math.hypot(ahead, aside));
    const goal = this.#trip && this.enabled ? this.#onTrip(this.#trip, dt) : { x: (Math.sin(this.yaw) * ahead + Math.cos(this.yaw) * aside) * pace, z: (Math.cos(this.yaw) * ahead - Math.sin(this.yaw) * aside) * pace };
    const isBraking = Math.hypot(goal.x, goal.z) < Math.hypot(this.#speed.x, this.#speed.z);
    const ease = 1 - Math.exp(-(isBraking ? BRAKE : GATHER) * dt);
    this.#speed.x += (goal.x - this.#speed.x) * ease;
    this.#speed.z += (goal.z - this.#speed.z) * ease;
    if (this.moving) this.at = step(plan, this.at, { x: this.#speed.x * dt, z: this.#speed.z * dt });
  }

  /** Something you ride goes its own way, and you with it. Keys to the side turn your view, and it follows. */
  #onWheels(drive: Drive, dt: number, ahead: number, aside: number, plan: TownPlan): void {
    this.yaw += aside * KEY_TURN * dt;
    const { x, z } = this.at;
    this.at = { ...drive.update(dt, ahead, this.yaw, this.at, plan), house: null, floor: 0 };
    if (drive.aim && !this.isCalm && !this.#drag) this.yaw += wrap(drive.heading - this.yaw) * (1 - Math.exp(-2.6 * dt));
    if (dt > 0) { this.#speed.x = (this.at.x - x) / dt; this.#speed.z = (this.at.z - z) / dt; }
  }

  update(dt: number, plan: TownPlan, camera: T.PerspectiveCamera, still: boolean): void {
    const wants = new Set(this.enabled ? [...this.#held].map((k) => KEYS[k]) : []);
    const on = (k: (typeof KEYS)[string]): number => (wants.has(k) ? 1 : 0);
    this.yaw += (on('turnLeft') - on('turnRight')) * KEY_TURN * dt;
    const glide = this.isCalm ? 1 : 1 - Math.exp(-GLIDE * dt);
    this.yaw += this.#owed.yaw * glide;
    this.pitch = T.MathUtils.clamp(this.pitch + this.#owed.pitch * glide, -MOST_TILT, MOST_TILT);
    this.#owed = { yaw: this.#owed.yaw * (1 - glide), pitch: this.#owed.pitch * (1 - glide) };
    if (this.enabled && this.#edge !== null && this.#isWalking) this.yaw += (Math.max(0, EDGE - this.#edge) - Math.max(0, this.#edge - 1 + EDGE)) / EDGE * EDGE_TURN * dt;
    const ahead = Math.min(1, on('forward') + Number(this.#pull && this.enabled)) - on('back');
    const aside = on('left') - on('right');
    this.#curve += ((this.curves && !this.drive ? aside : 0) - this.#curve) * (1 - Math.exp(-5 * dt));
    this.yaw += this.#curve * CURVE * dt;
    if (this.#turn) {
      const [turn, tilt] = [wrap(this.#turn.yaw - this.yaw), this.#turn.pitch - this.pitch];
      const ease = this.isCalm ? 1 : 1 - Math.exp(-6 * dt);
      this.yaw += turn * ease;
      this.pitch += tilt * ease;
      if (Math.abs(turn) + Math.abs(tilt) < 0.01) this.#turn = null;
    }
    const before = this.at;
    if (this.drive) this.#onWheels(this.drive, dt, ahead, aside, plan); else this.#onFeet(dt, ahead, aside, plan);
    const walked = Math.hypot(this.at.x - before.x, this.at.z - before.z);
    this.#progress = dt > 0 ? walked / dt : this.#progress;
    this.#stride += walked;
    this.#height += (this.#ground(plan) - this.#height) * (1 - Math.exp(-14 * dt));
    if (this.#air.y > 0 || this.#air.up > 0) {
      const up = this.#air.up - GRAVITY * dt;
      const y = this.#air.y + up * dt;
      this.#air = y > 0 ? { y, up } : { y: 0, up: 0 };
    }
    const pace01 = this.#air.y > 0 || this.drive ? 0 : Math.min(1, Math.hypot(this.#speed.x, this.#speed.z) / WALK);
    const bob = still ? 0 : Math.sin((this.#stride / STRIDE) * Math.PI * 2) * 0.014 * pace01;
    camera.position.set(this.at.x, this.#height + this.#air.y + (this.drive?.model.id === 'car' ? CAR_EYES : EYES) + bob, this.at.z);
    camera.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ');
  }

  dispose(): void { this.release(); this.#off(); }
}
