import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import type { Food } from '../foods.ts';
import type { Act } from './cast.ts';
import { type Point, route, type Spot } from './plan.ts';
import { LIFT_EXIT } from './walk.ts';
import { isPlayful } from './looks.ts';
import { dice, hash } from './random.ts';

export const WALK_SPEED = 1.15;
export const FADE = 0.45;
const TURN_SPEED = 5;
const NOTICE = 3.6;
const LOOK_FAR = 1.05;
const CHAT_SECONDS = 2.6;
const ARM_REACH = 1.2;

/** What each place and state allows, with how often it is chosen. */
function wishes(agent: Agent, spot: Spot): readonly (readonly [Act, number])[] {
  if (spot.use === 'desk') return agent.state === 'working' ? [['type', 8], ['think', 2]] : isPlayful() ? [['think', 3], ['yawn', 2]] : [['think', 1]];
  if (spot.use === 'front') return isPlayful() ? [['wave', 6], ['stand', 2], ['look', 1]] : [['stand', 4], ['wave', 3], ['look', 1]];
  if (spot.use === 'sofa') return [['sit', 3], ['sit_drink', 3], ['sit_phone', 1], ['sit_read', 3], ['sit_text', 3]];
  if (spot.use === 'table') return [['think', 3], ['sit_drink', 4], ['sit_text', 2], ['sit_read', 1]];
  if (spot.use === 'dock') return agent.state === 'working' ? [['type', 5], ['think', 2]] : agent.state === 'needs_you' ? [['wave', 1]] : [['stand', 1]];
  return [['drink', 4], ['phone', 2], ['text', 3], ['read', 2], ['look', 2], ['stand', 2], ['yawn', isPlayful() ? 4 : 1], ['wave', isPlayful() ? 2 : 0]];
}

export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const V = new T.Vector3();
const FOLDER = new T.BoxGeometry(0.3, 0.22, 0.03);
const PAPERS = { assigned: new T.MeshStandardMaterial({ color: '#ffb21a', roughness: 0.7 }), reported: new T.MeshStandardMaterial({ color: '#2bb673', roughness: 0.7 }) } as const;

const AT_LIFT: Spot = { x: LIFT_EXIT.x, z: LIFT_EXIT.z, yaw: Math.PI, use: 'stand', out: LIFT_EXIT };

/** `to` is null when the other one is on another floor: then the folder goes to the lift. */
interface Errand { to: Figure | null; beside: Spot; stage: 'going' | 'there' | 'back'; until: number; folder: T.Mesh }

/** One agent in the office: where they are, what they do and whom they look at. Subclasses are only the body. */
export abstract class Figure {
  readonly root = new T.Group();
  readonly seed: number;
  protected readonly roll: () => number;
  protected time = 0;
  /** 0 to 1: how much they are looking at someone, and which way. */
  protected gaze = { on: 0, turn: 0, tilt: 0 };
  protected shut = false;
  /** 0 to 1: off the ground in a jump. */
  air = 0;
  /** What they eat, and how much of it is gone, from 0 to 1. */
  protected food: Food = 'bread';
  protected eaten = 0;
  /** Metres a second while walking. */
  protected pace = WALK_SPEED;
  #act: Act = 'stand';
  #until = 0;
  #last: Act[] = [];
  #path: Point[] = [];
  #blink = 1;
  #errand: Errand | null = null;
  #listening: { to: Figure; until: number } | null = null;

  constructor(public agent: Agent, public spot: Spot) {
    this.seed = hash(agent.id);
    this.roll = dice(this.seed);
    this.root.position.set(spot.x, 0, spot.z);
    this.root.rotation.y = spot.yaw;
  }

  /** Starts a movement and says for how many seconds it should go on. */
  protected abstract show(act: Act, fade: number): number;
  /** Moves the body by `dt`. `gaze` and `shut` are already up to date. */
  protected abstract animate(dt: number): void;
  /** Above the head, in the world. */
  abstract top(out: T.Vector3): T.Vector3;
  abstract dispose(): void;

  get act(): Act { return this.#act; }
  get walking(): boolean { return this.#path.length > 0; }
  /** Called once the body is ready. */
  begin(): void { this.#next(0); this.animate(this.roll() * 4); }

  /** New facts from the files. A new place means getting up and walking there. */
  meet(agent: Agent, spot: Spot, still: boolean): void {
    const changed = agent.state !== this.agent.state;
    this.agent = agent;
    if (spot !== this.spot) {
      const from = this.#errand?.beside ?? this.spot;
      this.#endErrand();
      this.spot = spot;
      if (still) { this.root.position.set(spot.x, 0, spot.z); this.root.rotation.y = spot.yaw; this.#path = []; this.#next(0); } else this.#go(from, spot);
    } else if (changed && !this.walking && !this.#errand) this.#next();
  }

  /** Waves once, unless they sit, walk or work. */
  cheer(): void { if (!this.walking && !this.#errand && (this.spot.use === 'stand' || this.spot.use === 'front')) this.#start('wave', FADE); }

  /** Walks a folder over to someone, has a word and comes back. False while they are busy walking, so it can be tried again. */
  deliver(to: Figure | null, kind: keyof typeof PAPERS): boolean {
    if (this.#errand || this.walking || to === this) return false;
    const beside = to ? this.#besideOf(to.spot) : AT_LIFT;
    const folder = new T.Mesh(FOLDER, PAPERS[kind]);
    folder.position.set(0, 1.02, 0.34);
    folder.rotation.x = -0.5;
    this.root.add(folder);
    this.#errand = { to, beside, stage: 'going', until: 0, folder };
    this.#go(this.spot, beside);
    return true;
  }
  #besideOf(near: Spot): Spot {
    const side = near.use === 'desk' || near.use === 'front' || near.use === 'dock';
    const at = side && near.use !== 'dock' ? { x: near.x + ARM_REACH, z: near.z } : near.out;
    return { ...at, yaw: Math.atan2(near.x - at.x, near.z - at.z), use: 'stand', out: near.out };
  }
  /** Someone left the room: stop talking to them. */
  forget(other: Figure): void {
    if (this.#listening?.to === other) this.#listening = null;
    if (this.#errand?.to === other) this.#errand = { ...this.#errand, to: null };
  }
  #endErrand(): void { this.#errand?.folder.removeFromParent(); this.#errand = null; }

  #arrive(): void {
    const e = this.#errand;
    if (!e) { this.#next(); return; }
    if (e.stage === 'back') { this.#endErrand(); this.#next(); return; }
    this.#errand = { ...e, stage: 'there', until: this.time + CHAT_SECONDS };
    if (e.to) e.to.#listening = { to: this, until: e.to.time + CHAT_SECONDS };
    this.#start(e.to ? 'talk' : 'look', FADE);
  }

  #go(from: Spot, to: Spot): void {
    this.#path = route({ x: this.root.position.x, z: this.root.position.z }, from, to);
    if (this.walking) this.#start('walk', FADE); else this.#arrive();
  }

  #next(fade = FADE): void {
    const options = wishes(this.agent, this.spot);
    const fresh = options.filter(([a]) => !this.#last.slice(-2).includes(a));
    const from = fresh.length ? fresh : options;
    let roll = this.roll() * from.reduce((n, [, w]) => n + w, 0);
    const act = (from.find(([, w]) => (roll -= w) <= 0) ?? from[0]!)[0];
    this.#last = [...this.#last.slice(-3), act];
    this.#start(act, fade);
  }
  #start(act: Act, fade: number): void { this.#act = act; this.#until = this.time + this.show(act, fade); }

  /** Puts food in the hand for the next bites. */
  serve(food: Food, eaten: number): void {
    if (food !== this.food && this.#act === 'eat') this.#act = 'stand'; // the hand is filled when a movement starts
    this.food = food;
    this.eaten = eaten;
  }

  /** For the visitor's own body: someone else decides where it goes, this only moves the limbs. */
  steer(dt: number, act: Act, pace: number): void {
    this.time += dt;
    this.pace = act === 'walk' || act === 'ride' ? pace : WALK_SPEED;
    if (act !== this.#act) this.#start(act, FADE / 2);
    this.#blinks(dt);
    this.animate(dt);
  }
  #blinks(dt: number): void {
    this.#blink -= dt;
    if (this.#blink < 0) this.#blink = 2 + this.roll() * 4;
    this.shut = this.#blink < 0.14;
  }

  /** `eye` is where the visitor's eyes are, `watch` is someone they are waiting for. Both in world space. */
  update(dt: number, eye: T.Vector3 | null, watch: T.Vector3 | null): void {
    this.time += dt;
    if (this.walking) this.#stroll(dt);
    else {
      const goal = this.#errand?.beside ?? this.spot;
      this.root.rotation.y += wrap(goal.yaw - this.root.rotation.y) * Math.min(1, dt * TURN_SPEED);
      const e = this.#errand;
      if (e?.stage === 'there') {
        if (this.time > e.until) { e.folder.visible = false; this.#errand = { ...e, stage: 'back' }; this.#go(e.beside, this.spot); }
      } else if (this.time > this.#until) this.#next();
    }
    this.#blinks(dt);
    if (this.#listening && this.time > this.#listening.until) this.#listening = null;
    this.#look(dt, eye, this.#listening?.to.top(new T.Vector3()) ?? watch);
    this.animate(dt);
  }

  #stroll(dt: number): void {
    const to = this.#path[0]!;
    const at = this.root.position;
    const dx = to.x - at.x; const dz = to.z - at.z;
    const far = Math.hypot(dx, dz);
    const step = WALK_SPEED * dt;
    this.root.rotation.y += wrap(Math.atan2(dx, dz) - this.root.rotation.y) * Math.min(1, dt * TURN_SPEED * 1.6);
    if (far > step) { at.x += (dx / far) * step; at.z += (dz / far) * step; return; }
    at.set(to.x, 0, to.z);
    this.#path = this.#path.slice(1);
    if (!this.walking) this.#arrive();
  }

  #look(dt: number, eye: T.Vector3 | null, watch: T.Vector3 | null): void {
    this.top(V);
    V.y -= 0.3;
    const goal = this.#listening ? watch : eye && V.distanceTo(eye) < NOTICE ? eye : this.agent.state === 'waiting_helper' ? watch : null;
    const { on, turn, tilt } = this.gaze;
    const ease = (k: number): number => Math.min(1, dt * k);
    if (goal) {
      const facing = this.root.rotation.y + (this.root.parent?.parent?.rotation.y ?? 0);
      const yaw = wrap(Math.atan2(goal.x - V.x, goal.z - V.z) - facing);
      const pitch = Math.atan2(goal.y - V.y, Math.hypot(goal.x - V.x, goal.z - V.z));
      if (Math.abs(yaw) < 1.9) {
        this.gaze = { on: on + (1 - on) * ease(3.5), turn: turn + (T.MathUtils.clamp(yaw, -LOOK_FAR, LOOK_FAR) - turn) * ease(5), tilt: tilt + (T.MathUtils.clamp(pitch, -0.35, 0.4) - tilt) * ease(5) };
        return;
      }
    }
    this.gaze = { on: on * (1 - ease(3.5)), turn, tilt };
  }

  protected leave(): void { this.#endErrand(); this.root.removeFromParent(); }
}
