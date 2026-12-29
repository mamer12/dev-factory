import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import { type Act, loadBody } from './cast.ts';
import { openWay } from './chase.ts';
import { type Figure, wrap } from './figure.ts';
import { HOST } from './lobby.ts';
import { look } from './looks.ts';
import { KERB } from './plan.ts';
import { Person } from './person.ts';
import type { Spot, TownPlan } from './plan.ts';
import { Toy } from './toy.ts';
import { Scarf } from './scarf.ts';
import type { Food } from '../foods.ts';
import type { Me } from './me.ts';
import type { Seat } from './garage.ts';
import { BODIES, isWoman } from './wardrobe.ts';
import type { Place } from './walk.ts';
import { EYES, type Walker } from './walker.ts';

const BEHIND = 3.3;
const CLOSEST = 1.7;
const FARTHEST = 7;
const ASIDE = 0.42;
const OVER = 0.3;
/** While you choose clothes the camera comes closer and leaves room for the panel. */
const MIRROR = { behind: 3, aside: 0.95, over: 0 } as const;
const MIRROR_SMALL = { behind: 4.2, aside: 0, over: -1 } as const;
/** Looks down a little, so all of you is in the picture. */
const TILT = -0.13;
/** Closer than this you would look at the inside of your own head. */
const TOO_CLOSE = 0.75;
const TURN = 8;
/** The camera hangs on a soft spring, so small steps and turns do not shake it. */
const FOLLOWS = 9;
/** You lean into a run and into a curve. */
const LEAN = 0.022;
const BANK = 0.05;
const MOST_LEAN = 0.14;
const HELLO_SECONDS = 2.8;
/** Legs can only go so fast. Above this the steps get longer instead. */
const FASTEST_LEGS = 2.5;
const JUMP = 1.5;

/** Where the scarf is tied, in metres. */
const NECK = 1.26;
const SLIDE_SECONDS = 0.45;

/** Where your body is while you sit or have a coffee, in the town's own measures. */
export interface Rest { x: number; z: number; yaw: number; act: Act; food?: Food; /** From 0 to 1. */ eaten?: number }

/** A costume from the same wardrobe as everyone else. */
const agentFor = (n: number): Agent => ({ ...HOST, id: `you-${n}`, name: isWoman(BODIES[n]!) ? 'Sara' : 'Omar', role: 'You' });

/** Your own character, and the camera that walks behind it. */
export class You {
  readonly root = new T.Group();
  /** Only in the calm town. It hangs in the world, not on the body, so it can trail behind. */
  readonly scarf = new Scarf('#d1553e');
  #figure: Figure | null = null;
  #chosen = '';
  #body = -1;
  #far = BEHIND;
  #seat = { behind: BEHIND, aside: ASIDE, over: OVER };
  #reach = 1;
  #hello = 0;
  #time = 0;
  #pivot = new T.Vector3();
  readonly #feet = new T.Vector3();
  #lean = { on: 0, side: 0 };
  #last = { x: NaN, z: NaN };
  #isNew = true;
  #slide = 0;
  #seatAt = { x: 0, z: 0 };
  #gone = false;

  constructor(readonly onReady: () => void) { this.root.visible = this.scarf.mesh.visible = false; }

  async choose(me: Me): Promise<void> {
    const next = JSON.stringify(me);
    if (next === this.#chosen) return;
    this.#chosen = next;
    // The same body in other clothes: no need to come in again.
    if (this.#figure instanceof Person && this.#body === me.body) { this.#figure.wear(me, BODIES[me.body]!); this.onReady(); return; }
    const agent = agentFor(me.body);
    const spot: Spot = { x: 0, z: 0, yaw: this.#figure?.root.rotation.y ?? 0, use: 'stand', out: { x: 0, z: 0 } };
    try {
      const name = BODIES[me.body]!;
      const figure = look().people === 'toy' ? new Toy(agent, spot, me) : new Person(agent, await loadBody(name), spot);
      if (this.#gone || this.#chosen !== next) { figure.dispose(); return; }
      if (figure instanceof Person) figure.wear(me, name);
      // Someone else now: turn around and wave, so you can see who you are now.
      if (this.#figure && this.#body !== me.body) this.#hello = this.#time + HELLO_SECONDS; else if (!this.#figure) this.#isNew = true;
      this.#figure?.dispose();
      this.#figure = figure;
      this.#body = me.body;
      this.root.add(figure.root);
      this.onReady();
    } catch (error) {
      console.error('[you]', error);
      if (this.#chosen === next) this.#chosen = '';
    }
  }

  /** The ground under the feet, for the soft shadow under them. */
  get at(): T.Vector3 { return this.#feet; }
  get shown(): boolean { return this.root.visible && this.#figure !== null; }

  /** Which way to face so the camera has room behind you. The smallest turn that works. */
  static roomyYaw(plan: TownPlan, at: Place, yaw: number, height: number): number {
    const eye = new T.Vector3(at.x, height + EYES, at.z);
    const room = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].map((n) => yaw + (n * Math.PI) / 6).map((y) => {
      const goal = eye.clone().add(new T.Vector3(-Math.sin(y) * MIRROR.behind - Math.cos(y) * MIRROR.aside, 0, -Math.cos(y) * MIRROR.behind + Math.sin(y) * MIRROR.aside));
      return { y, free: openWay(plan, at, eye, goal, KERB) };
    });
    const most = Math.max(...room.map((r) => r.free));
    return room.find((r) => r.free > most - 0.02)!.y;
  }

  /** The mouse wheel brings the camera closer or further away. */
  zoom(by: number): void { this.#far = T.MathUtils.clamp(this.#far * Math.exp(by * 0.0012), CLOSEST, FARTHEST); }

  /** Puts the body where you walk and the camera behind it. `camera` comes in at your own eyes. */
  follow(dt: number, walker: Walker, plan: TownPlan, camera: T.PerspectiveCamera, { isTalking, isDressing, isSmall, still, rest, seat }: { rest: Rest | null; seat: Seat | null; isTalking: boolean; isDressing: boolean; isSmall: boolean; still: boolean }): void {
    this.#time += dt;
    const { x, z } = walker.at;
    const isJump = !(Math.hypot(x - this.#last.x, z - this.#last.z) < JUMP);
    this.#last = { x, z };
    // Sitting down is a short slide from where you stand to the seat.
    this.#slide = still ? Number(rest !== null) : T.MathUtils.clamp(this.#slide + (rest ? dt : -dt) / SLIDE_SECONDS, 0, 1);
    if (rest) this.#seatAt = rest;
    const near = this.#slide * this.#slide * (3 - 2 * this.#slide);
    this.root.position.set(x + (this.#seatAt.x - x) * near, walker.height + walker.air + (seat?.lift ?? 0), z + (this.#seatAt.z - z) * near);
    this.#feet.copy(this.root.position).setY(walker.height);
    this.#pose(dt, walker, isJump, isTalking, isDressing, rest, seat);
    const want = isDressing ? (isSmall ? MIRROR_SMALL : MIRROR) : seat ? { behind: this.#far + (seat.act === 'drive' ? 3.2 : 1.5), aside: 0, over: seat.act === 'drive' ? 1.15 : 0.6 } : { behind: this.#far, aside: ASIDE, over: OVER };
    const ease = still || isJump ? 1 : 1 - Math.exp(-6 * dt);
    const { behind, aside, over } = this.#seat;
    this.#seat = { behind: behind + (want.behind - behind) * ease, aside: aside + (want.aside - aside) * ease, over: over + (want.over - over) * ease };

    // It rises only a little when you jump.
    const stand = camera.position.clone().setY(walker.height + EYES + walker.air * 0.35);
    if (still || isJump) this.#pivot.copy(stand); else this.#pivot.lerp(stand, 1 - Math.exp(-FOLLOWS * dt));
    const eye = this.#pivot.clone();
    camera.rotateX(TILT);
    const ahead = camera.getWorldDirection(new T.Vector3());
    const right = new T.Vector3(-Math.cos(walker.yaw), 0, Math.sin(walker.yaw));
    const goal = eye.clone().addScaledVector(ahead, -this.#seat.behind).addScaledVector(right, this.#seat.aside);
    goal.y += this.#seat.over;
    const free = openWay(plan, walker.at, eye, goal, KERB);
    // Walls push the camera in at once. It drifts back out slowly.
    this.#reach = free < this.#reach || isJump || still ? free : this.#reach + (free - this.#reach) * Math.min(1, dt * 3.5);
    camera.position.lerpVectors(eye, goal, this.#reach);
    this.root.visible = this.#reach * this.#seat.behind > TOO_CLOSE;
    this.#trail(still ? 0 : dt, walker, isJump);
  }

  #trail(dt: number, walker: Walker, isJump: boolean): void {
    const body = this.#figure;
    this.scarf.mesh.visible = look().land === 'story' && this.root.visible && body !== null;
    if (!this.scarf.mesh.visible || !body) return;
    const turn = body.root.rotation.y;
    const back = new T.Vector3(-Math.sin(turn), 0, -Math.cos(turn));
    const neck = this.root.position.clone().addScaledVector(back, 0.13 - this.#lean.on).setY(this.root.position.y + NECK * body.root.scale.y);
    this.scarf.update(dt, neck, back, walker.height, isJump);
  }

  #pose(dt: number, walker: Walker, isJump: boolean, isTalking: boolean, isDressing: boolean, rest: Rest | null, seat: Seat | null): void {
    const figure = this.#figure;
    if (!figure) return;
    const isFresh = isJump || this.#isNew;
    this.#isNew = false;
    const { x, z } = walker.speed;
    const pace = Math.hypot(x, z);
    const isWalking = pace > 0.25;
    if (isWalking || isTalking) this.#hello = 0;
    const isGreeting = this.#hello > this.#time;
    const { rotation } = figure.root;
    if (seat) {
      rotation.order = 'YXZ';
      rotation.set(0, seat.heading, seat.lean);
      this.#lean = { on: 0, side: 0 };
      figure.air = 0;
      figure.steer(dt, seat.act, seat.steps);
      return;
    }
    const goal = rest ? rest.yaw : isGreeting || isDressing ? walker.yaw + Math.PI : isWalking ? Math.atan2(x, z) : isTalking ? walker.yaw : rotation.y;
    rotation.y = isFresh ? walker.yaw : rotation.y + wrap(goal - rotation.y) * Math.min(1, dt * TURN);
    const turned = wrap(goal - rotation.y);
    const lean = isWalking && !rest ? { on: Math.min(MOST_LEAN, pace * LEAN), side: T.MathUtils.clamp(-turned * pace * BANK, -MOST_LEAN, MOST_LEAN) } : { on: 0, side: 0 };
    const soft = 1 - Math.exp(-7 * dt);
    this.#lean = { on: this.#lean.on + (lean.on - this.#lean.on) * soft, side: this.#lean.side + (lean.side - this.#lean.side) * soft };
    rotation.order = 'YXZ';
    rotation.x = this.#lean.on;
    rotation.z = this.#lean.side;
    figure.air = T.MathUtils.lerp(figure.air, walker.air > 0.02 ? 1 : 0, 1 - Math.exp(-12 * dt));
    if (rest?.food) figure.serve(rest.food, rest.eaten ?? 0);
    figure.steer(dt, rest ? rest.act : isGreeting ? 'wave' : isWalking ? 'walk' : isTalking ? 'talk' : 'stand', Math.min(FASTEST_LEGS, pace));
  }

  hide(): void { this.root.visible = this.scarf.mesh.visible = false; this.#last = { x: NaN, z: NaN }; this.#reach = 1; this.#slide = 0; }
  dispose(): void { this.#gone = true; this.scarf.dispose(); this.#figure?.dispose(); this.root.removeFromParent(); }
}
