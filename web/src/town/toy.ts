import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import type { Act } from './cast.ts';
import { foodShape, leftOf } from './food.ts';
import { type Look, lookOf } from './costume.ts';
import { extrasFor } from './extras.ts';
import type { Me } from './me.ts';
import { Figure } from './figure.ts';
import { ball, limb, lump, type Piece, SOFT, Springs } from './lump.ts';
import { look as town } from './looks.ts';
import type { Spot } from './plan.ts';

const HIPS = 0.8;
const HIPS_SEATED = 0.57;
const THIGH = 0.34;
const SHIN = 0.33;
const UPPER_ARM = 0.2;
const INK = '#262b3d';
/** Hats are made for real heads. A toy's head is bigger and rounder. */
const HAT_FIT = { cap: { y: 0.256, z: 0.176, scale: [2.05, 1.3, 1.95] }, other: { y: 0.15, z: 0.178, scale: [2.2, 2.2, 2.2] } } as const;
const JOINTS = ['y', 'lean', 'sway', 'twist', 'armLx', 'armLz', 'elbowL', 'armRx', 'armRz', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR', 'headX', 'headY', 'headZ'] as const;
type Pose = Partial<Record<(typeof JOINTS)[number], number>>;
type Thing = 'cup' | 'phone' | 'paper';

const THING: Readonly<Record<Thing, () => T.BufferGeometry>> = {
  cup: () => lump([new T.CylinderGeometry(0.05, 0.042, 0.11, 18), '#ffffff'], [new T.CylinderGeometry(0.044, 0.044, 0.012, 18).translate(0, 0.055, 0), '#8a4b22']),
  phone: () => lump([new T.BoxGeometry(0.085, 0.16, 0.014), INK], [new T.BoxGeometry(0.07, 0.135, 0.004).translate(0, 0, 0.009), '#8fd0ff']),
  paper: () => lump([new T.BoxGeometry(0.26, 0.33, 0.01), '#fffdf4'], [new T.BoxGeometry(0.18, 0.03, 0.004).translate(0, 0.1, 0.007), '#ff7d68'], [new T.BoxGeometry(0.18, 0.12, 0.004).translate(0, -0.02, 0.007), '#d9dee8']),
};
const HOLDS: Readonly<Partial<Record<Act, Thing>>> = { drink: 'cup', sit_drink: 'cup', phone: 'phone', text: 'phone', sit_phone: 'phone', sit_text: 'phone', read: 'paper', sit_read: 'paper' };
const SEATED: ReadonlySet<Act> = new Set<Act>(['type', 'think', 'ride', 'drive', 'sit', 'sit_drink', 'sit_phone', 'sit_read', 'sit_text']);

/** Hair is a cap around the head with the face left open: `open` is how wide, `tip` how far the opening looks down. */
const shell = (r: number, open: number, tip: number): T.BufferGeometry => new T.SphereGeometry(r, 26, 18, 0, Math.PI * 2, open, Math.PI - open).rotateX(Math.PI / 2 + tip).translate(0, 0.2, -0.012);

function hairOf({ hair, hairColor }: Look): Piece[] {
  if (hair === 'hijab') return [[shell(0.226, 0.86, 0.02), hairColor], [ball(0.17, 0, 0.015, -0.015, 1.05, 0.62, 0.95), hairColor]];
  if (hair === 'curly') return Array.from({ length: 15 }, (_, i): Piece => { const a = i * 2.4; const up = 1 - (i / 15) * 0.95; const flat = Math.sqrt(1 - up * up); return [ball(0.088, Math.cos(a) * flat * 0.165, 0.245 + up * 0.13, Math.sin(a) * flat * 0.15 - 0.045), hairColor]; });
  const cap: Piece = [shell(0.216, 1.02, 0.52), hairColor];
  if (hair === 'long') return [cap, [ball(0.19, 0, 0.09, -0.09, 1.08, 1.25, 0.62), hairColor]];
  if (hair === 'bun') return [cap, [ball(0.095, 0, 0.42, -0.09), hairColor]];
  if (hair === 'side') return [cap, [ball(0.12, 0.05, 0.36, 0.08, 1.35, 0.55, 0.9), hairColor]];
  return [cap];
}

function headOf(look: Look): T.BufferGeometry {
  const { skin } = look;
  const pieces: Piece[] = [
    [ball(0.2, 0, 0.2, 0, 0.97, 1, 0.94), skin], [ball(0.027, 0, 0.17, 0.188), skin], [ball(0.036, -0.195, 0.19, 0), skin], [ball(0.036, 0.195, 0.19, 0), skin],
    [new T.TorusGeometry(0.042, 0.0085, 8, 16, Math.PI * 0.8).rotateZ(Math.PI * 1.1).rotateX(-0.28).translate(0, 0.128, 0.176), '#9c3b36'], ...hairOf(look),
  ];
  for (const s of [-1, 1]) {
    pieces.push([new T.CapsuleGeometry(0.0085, 0.04, 4, 8).rotateZ(Math.PI / 2 + s * 0.12).translate(s * 0.074, 0.282, 0.168), look.hair === 'hijab' ? '#33241c' : look.hairColor], [ball(0.03, s * 0.115, 0.148, 0.146, 1, 0.7, 0.4), '#ff9c8a']);
    if (look.glasses) pieces.push([new T.TorusGeometry(0.048, 0.007, 8, 24).translate(s * 0.074, 0.224, 0.192), INK]);
  }
  if (look.beard) pieces.push([new T.SphereGeometry(0.2, 22, 14, 0, Math.PI, Math.PI * 0.62, Math.PI * 0.38).scale(1, 1, 0.97).translate(0, 0.197, 0.008), look.hairColor]);
  if (look.headphones) pieces.push([new T.TorusGeometry(0.222, 0.016, 8, 28, Math.PI).translate(0, 0.2, 0), '#ff6b52'], [ball(0.06, -0.215, 0.19, 0, 0.55, 1, 1), INK], [ball(0.06, 0.215, 0.19, 0, 0.55, 1, 1), INK]);
  return lump(...pieces);
}

/** Managers wear a tie, team leads a badge on a ribbon. Everyone else is off the hook. */
function bodyOf(look: Look, level: Agent['level']): T.BufferGeometry {
  const pieces: Piece[] = [[new T.CapsuleGeometry(0.165, 0.2, 8, 22).scale(1.12, 1, 0.84).translate(0, 0.23, 0), look.shirt], [ball(0.172, 0, 0.03, 0, 1.06, 0.72, 0.86), look.trousers], [ball(0.062, 0, 0.44, 0, 1, 1.1, 1), look.skin]];
  if (level === 'manager') pieces.push([new T.ConeGeometry(0.038, 0.24, 4).scale(1, 1, 0.3).rotateX(Math.PI - 0.06).translate(0, 0.27, 0.142), '#d8343f'], [ball(0.024, 0, 0.392, 0.124), '#d8343f']);
  if (level === 'team_lead') pieces.push([new T.TorusGeometry(0.1, 0.008, 6, 24).scale(0.85, 1.2, 1).rotateX(-0.28).translate(0, 0.33, 0.115), '#ffc843'], [new T.BoxGeometry(0.075, 0.1, 0.012).translate(0, 0.19, 0.15), '#ffffff'], [new T.BoxGeometry(0.05, 0.03, 0.006).translate(0, 0.2, 0.158), '#3f7dff']);
  return lump(...pieces);
}

/** In the calm town everyone wears wide trousers, wide sleeves and quiet colours. Each part still hangs on its own joint, so it folds when they sit. */
const QUIET = ['#4c678f', '#5f8f8a', '#b9674f', '#86607c', '#c08e45', '#6f7f56', '#55617c', '#a8584a', '#ede0c8', '#7d6a5c'];
const quiet = (color: string): string => QUIET[[...color].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7) % QUIET.length]!;
const cloth = (top: number, low: number, long: number): T.BufferGeometry => new T.CylinderGeometry(top, low, long, 16).translate(0, -long / 2, 0);

/** A smooth little toy person. Every joint is on a spring, so nothing snaps. */
export class Toy extends Figure {
  readonly #body = new T.Group();
  readonly #head = new T.Group();
  readonly #eyes: T.Mesh;
  readonly #arms: readonly [T.Group, T.Group];
  readonly #elbows: readonly [T.Group, T.Group];
  readonly #legs: readonly [T.Group, T.Group];
  readonly #knees: readonly [T.Group, T.Group];
  readonly #pose = new Springs(JOINTS);
  #hat: T.Mesh | null = null;
  #thing: T.Mesh | null = null;
  #strides = 0;

  /** `me` is given for your own character: your choices come before the ones made by chance. */
  constructor(agent: Agent, spot: Spot, me: Me | null = null) {
    super(agent, spot);
    const usual = lookOf(agent);
    const isStory = town().land === 'story';
    const look: Look = !me ? (isStory ? { ...usual, shirt: quiet(usual.shirt), trousers: '#4a4550' } : usual) : {
      ...usual, shirt: me.outfit || (isStory ? '#46597d' : usual.shirt), trousers: me.trousers || (isStory ? '#313a52' : usual.trousers), skin: me.skin || usual.skin, hair: me.hair || usual.hair, hairColor: me.hairColor || (isStory ? '#2b2733' : usual.hairColor),
      beard: usual.beard && !me.hair, glasses: me.glasses, headphones: me.headphones, height: me.height,
    };
    const robe = (...pieces: Piece[]): Piece[] => (isStory ? pieces : []);
    const hang = (parent: T.Object3D, x: number, y: number, ...shapes: Piece[]): T.Group => { const g = new T.Group(); g.position.set(x, y, 0); g.add(this.#mesh(lump(...shapes))); parent.add(g); return g; };
    const pair = (make: (s: -1 | 1) => T.Group): readonly [T.Group, T.Group] => [make(-1), make(1)];
    this.root.add(this.#body);
    this.root.scale.setScalar(look.height);
    this.#body.add(this.#mesh(bodyOf(look, agent.level)), this.#head);
    this.#head.position.y = 0.46;
    // A belt, a crossed collar, and a head closer to life size.
    if (isStory) { this.#body.add(this.#mesh(lump([new T.CylinderGeometry(0.19, 0.195, 0.085, 22).scale(1, 1, 0.86).translate(0, 0.12, 0), agent.level === 'manager' ? '#d1553e' : agent.level === 'team_lead' ? '#dda64b' : '#e9dcc3'], ...[-1, 1].map((s): Piece => [new T.BoxGeometry(0.035, 0.24, 0.02).rotateZ(s * 0.42).translate(s * 0.05, 0.31, 0.132), '#f3e8d5'])))); this.#head.scale.setScalar(0.88); }
    this.#eyes = this.#mesh(lump(...[-1, 1].flatMap((s): Piece[] => [[ball(0.024, s * 0.074, 0, 0, 1, 1.35, 0.5), INK], [ball(0.007, s * 0.074 + 0.007, 0.012, 0.011), '#ffffff']])));
    this.#eyes.position.set(0, 0.222, 0.176);
    this.#head.add(this.#mesh(headOf(look)), this.#eyes);
    const hat = me && extrasFor({ hat: me.hat, glasses: false, headphones: false });
    if (hat) {
      const { y, z, scale } = me.hat === 'cap' ? HAT_FIT.cap : HAT_FIT.other;
      hat.position.set(0, y, z);
      hat.scale.set(scale[0], scale[1], scale[2]);
      this.#hat = hat;
      this.#head.add(hat);
    }
    this.#arms = pair((s) => hang(this.#body, s * 0.205, 0.38, [limb(0.056, UPPER_ARM), look.shirt]));
    this.#elbows = pair((s) => hang(this.#arms[s < 0 ? 0 : 1], 0, -UPPER_ARM, ...robe([cloth(0.062, 0.115, 0.2), look.shirt]), [limb(0.05, 0.16), look.shirt], [ball(0.056, 0, -0.225, 0), look.skin]));
    this.#legs = pair((s) => hang(this.#body, s * 0.092, 0, ...robe([cloth(0.098, 0.128, THIGH + 0.02), look.trousers]), [limb(0.078, THIGH), look.trousers]));
    this.#knees = pair((s) => hang(this.#legs[s < 0 ? 0 : 1], 0, -THIGH, ...robe([cloth(0.126, 0.165, SHIN - 0.03), look.trousers]), [limb(0.07, SHIN), look.trousers], [ball(0.085, 0, -SHIN - 0.045, 0.045, 0.95, 0.72, 1.5), '#ffffff'], [ball(0.086, 0, -SHIN - 0.075, 0.045, 0.97, 0.38, 1.52), look.mug]));
    this.begin();
  }

  #mesh(g: T.BufferGeometry): T.Mesh { return new T.Mesh(g, SOFT); }
  top(out: T.Vector3): T.Vector3 { this.#head.getWorldPosition(out).y += 0.5; return out; }

  protected show(act: Act): number {
    const thing = HOLDS[act];
    this.#thing?.removeFromParent();
    this.#thing?.geometry.dispose();
    this.#thing = act === 'eat' ? this.#mesh(foodShape(this.food).scale(1.35, 1.35, 1.35)) : thing ? this.#mesh(THING[thing]()) : null;
    if (this.#thing) { this.#thing.position.set(thing === 'paper' ? -0.12 : 0, -0.25, 0.07); this.#thing.rotation.x = thing === 'cup' || act === 'eat' ? 1.5 : 1.1; this.#elbows[1].add(this.#thing); }
    return act === 'wave' ? 3.2 : act === 'yawn' ? 4 : 8 + this.roll() * 14;
  }

  protected animate(dt: number): void {
    const p = this.#pose.at;
    this.#strides += dt * this.pace * 6.4 * (1 - this.air);
    this.#pose.follow(this.#goal(), dt);
    if (this.act === 'eat') this.#thing?.scale.setScalar(leftOf(this.food, this.eaten));
    this.#body.position.y = p.y;
    this.#body.rotation.set(p.lean, p.twist, p.sway);
    this.#arms[0].rotation.set(p.armLx, 0, -p.armLz); this.#arms[1].rotation.set(p.armRx, 0, p.armRz);
    this.#elbows[0].rotation.x = p.elbowL; this.#elbows[1].rotation.x = p.elbowR;
    // Legs hang from the hips, so they undo the body's lean.
    const a = this.air;
    this.#legs[0].rotation.x = (p.legL - p.lean) * (1 - a) - 0.75 * a; this.#legs[1].rotation.x = (p.legR - p.lean) * (1 - a) - 0.15 * a;
    this.#knees[0].rotation.x = p.kneeL * (1 - a) + 1.1 * a; this.#knees[1].rotation.x = p.kneeR * (1 - a) + 0.6 * a;
    this.#arms[0].rotation.z -= 0.6 * a; this.#arms[1].rotation.z += 0.6 * a;
    const { on, turn, tilt } = this.gaze;
    this.#head.rotation.set(p.headX * (1 - on) - tilt * on - p.lean * on, p.headY * (1 - on) + turn * on, p.headZ, 'YXZ');
    this.#eyes.scale.y = this.shut ? 0.12 : 1;
  }

  #goal(): Pose {
    const t = this.time + (this.seed % 100);
    const s = (speed: number, shift = 0): number => Math.sin(t * speed + shift);
    const breath = s(2) * 0.006;
    const act = this.act;
    if (act === 'walk') {
      const w = Math.sin(this.#strides);
      const c = Math.cos(this.#strides);
      return { y: HIPS + Math.abs(c) * 0.035, lean: 0.06, sway: w * 0.04, twist: w * 0.09, legL: w * 0.62, legR: -w * 0.62, kneeL: Math.max(0, c) * 0.85 + 0.08, kneeR: Math.max(0, -c) * 0.85 + 0.08, armLx: -w * 0.55, armRx: w * 0.55, armLz: 0.12, armRz: 0.12, elbowL: -0.5, elbowR: -0.5, headY: -w * 0.05 };
    }
    const seat: Pose = SEATED.has(act) ? { y: HIPS_SEATED + breath, legL: -1.5, legR: -1.5, kneeL: 1.36 + s(1.1) * 0.03, kneeR: 1.36 } : { y: HIPS + breath, sway: s(0.7) * 0.018 };
    const rest: Pose = { ...seat, armLz: 0.13, armRz: 0.13, elbowL: -0.25, elbowR: -0.25, headY: s(0.45) * 0.22, headX: s(0.8) * 0.03 };
    const sip = s(0.7) > 0.45;
    switch (act) {
      case 'type': return { ...seat, lean: 0.09, armLx: -0.62, armRx: -0.62, armLz: -0.06, armRz: -0.06, elbowL: -0.92 + s(15) * 0.07, elbowR: -0.92 + s(17, 2) * 0.07, headX: 0.1 + s(0.9) * 0.05, headY: s(0.6) * 0.14 };
      case 'think': return { ...rest, lean: 0.05, armRx: -0.95, armRz: -0.32, elbowR: -2.05, armLx: -0.6, armLz: -0.12, elbowL: -0.9, headX: -0.08, headZ: 0.12 + s(0.7) * 0.03, headY: 0.18 + s(0.4) * 0.2 };
      case 'ride': {
        const [w, c] = [Math.sin(this.#strides), Math.cos(this.#strides)];
        return { ...seat, y: HIPS_SEATED, lean: 0.26, legL: -0.98 + w * 0.4, legR: -0.98 - w * 0.4, kneeL: 1 + c * 0.42, kneeR: 1 - c * 0.42, armLx: -0.95, armRx: -0.95, armLz: 0.12, armRz: 0.12, elbowL: -0.42, elbowR: -0.42, headX: -0.14 };
      }
      case 'drive': return { ...seat, lean: 0.02, armLx: -1.05, armRx: -1.05, armLz: -0.05, armRz: -0.05, elbowL: -0.5, elbowR: -0.5, headY: s(0.4) * 0.1 };
      case 'sit': return { ...rest, lean: -0.12, armLx: -0.4, armRx: -0.4, elbowL: -0.75, elbowR: -0.75 };
      case 'wave': return { ...rest, y: HIPS + Math.abs(s(4)) * 0.03, armRz: 2.55 + s(9) * 0.22, elbowR: -0.35 + s(9) * 0.2, headZ: s(4.5) * 0.08, headY: 0 };
      case 'look': return { ...rest, headY: s(0.8) * 0.75, twist: s(0.8) * 0.16 };
      case 'yawn': return { ...rest, armLz: 2.5, armRz: 2.5, elbowL: -0.7, elbowR: -0.7, headX: -0.32, lean: -0.1 };
      case 'talk': return { ...rest, armRx: -0.75 + s(5) * 0.22, elbowR: -1.1 + s(5.7) * 0.25, armLx: -0.35, elbowL: -0.9, headX: s(6) * 0.05, headZ: s(2.3) * 0.06, headY: 0 };
      case 'listen': return { ...rest, headX: 0.04 + s(3) * 0.06, headY: 0 };
      case 'drink': case 'sit_drink': return { ...rest, lean: act === 'sit_drink' ? -0.1 : 0, armRx: sip ? -1.25 : -0.55, armRz: sip ? -0.3 : 0.02, elbowR: sip ? -1.75 : -1.2, headX: sip ? -0.14 : 0.03 };
      case 'eat': { const bite = s(1.85) > 0.1; return { ...rest, armRx: bite ? -1.28 : -0.7, armRz: bite ? -0.32 : 0, elbowR: bite ? -1.82 : -1.3, headX: bite ? 0.02 + s(13) * 0.035 : 0.05, headY: s(0.4) * 0.12 }; }
      case 'phone': case 'sit_phone': return { ...rest, armRx: -0.75, armRz: 0.28, elbowR: -2.35, headZ: -0.12, headX: s(2.4) * 0.05, twist: s(0.5) * 0.12 };
      case 'text': case 'sit_text': return { ...rest, armRx: -0.62, elbowR: -1.45, armRz: -0.14, armLx: -0.55, armLz: -0.16, elbowL: -1.45 + s(11) * 0.05, headX: 0.3, headY: -0.06 };
      case 'read': case 'sit_read': return { ...rest, armRx: -0.85, armRz: -0.05, elbowR: -1.05, armLx: -0.85, armLz: -0.05, elbowL: -1.05, headX: 0.14, headY: s(1.1) * 0.13 };
      default: return rest;
    }
  }

  dispose(): void { this.leave(); this.#hat?.geometry.dispose(); this.root.traverse((o) => { if (o instanceof T.Mesh && o.material === SOFT) o.geometry.dispose(); }); }
}
