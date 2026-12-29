import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import type { Act } from './cast.ts';
import { Figure } from './figure.ts';
import { ball, limb, lump, type Piece, SHINY, Springs } from './lump.ts';
import type { Spot } from './plan.ts';

const ACCENTS = ['#ff7d68', '#25bfae', '#ffc843', '#5590ff', '#a877f0', '#85d162'] as const;
const SHELL = '#f4f5f8';
const DARK = '#20263a';
const JOINTS = ['y', 'lean', 'sway', 'spin', 'headX', 'headY', 'headZ', 'armL', 'armR', 'outL', 'outR'] as const;
/** The eyes tell the state: awake, asking, or asleep and charging. */
const EYES = { awake: new T.MeshBasicMaterial({ color: '#7df3ff', toneMapped: false }), asking: new T.MeshBasicMaterial({ color: '#ff9a5c', toneMapped: false }), asleep: new T.MeshBasicMaterial({ color: '#5b7fa8', toneMapped: false }) } as const;

/** A helper. It rolls on one ball, works at its dock and naps there when the job is done. */
export class Bot extends Figure {
  readonly #body = new T.Group();
  readonly #head = new T.Group();
  readonly #eyes: T.Mesh;
  readonly #wheel: T.Mesh;
  readonly #arms: readonly [T.Group, T.Group];
  readonly #pose = new Springs(JOINTS, 90, 13);

  constructor(agent: Agent, spot: Spot) {
    super(agent, spot);
    const accent = ACCENTS[this.seed % ACCENTS.length]!;
    const mesh = (...pieces: Piece[]): T.Mesh => new T.Mesh(lump(...pieces), SHINY);
    this.#wheel = mesh([ball(0.15), DARK], [new T.TorusGeometry(0.151, 0.012, 8, 32), accent], [new T.TorusGeometry(0.151, 0.012, 8, 32).rotateY(Math.PI / 2), accent]);
    this.#wheel.position.y = 0.15;
    this.#body.add(mesh([new T.CapsuleGeometry(0.17, 0.2, 10, 26).translate(0, 0.27, 0), SHELL], [new T.TorusGeometry(0.168, 0.016, 8, 36).rotateX(Math.PI / 2).translate(0, 0.17, 0), accent], [ball(0.034, 0, 0.32, 0.158, 1, 1, 0.5), accent]), this.#head);
    this.#head.position.y = 0.55;
    this.#head.add(mesh([ball(0.2, 0, 0.12, 0, 1.12, 0.82, 0.92), SHELL], [new T.SphereGeometry(0.2, 40, 14, 0, Math.PI * 2, 0, 0.78).rotateX(Math.PI / 2).scale(1.13, 0.83, 0.945).translate(0, 0.12, 0), DARK], [new T.CylinderGeometry(0.008, 0.008, 0.12, 8).translate(0.08, 0.32, 0), DARK], [ball(0.028, 0.08, 0.39, 0), accent], [ball(0.05, -0.222, 0.12, 0, 0.5, 1, 1), accent], [ball(0.05, 0.222, 0.12, 0, 0.5, 1, 1), accent]));
    this.#eyes = new T.Mesh(lump([ball(0.026, -0.065, 0, 0, 1, 1.4, 0.4), '#ffffff'], [ball(0.026, 0.065, 0, 0, 1, 1.4, 0.4), '#ffffff']), EYES.awake);
    this.#eyes.position.set(0, 0.125, 0.186);
    this.#head.add(this.#eyes);
    const arm = (s: number): T.Group => { const g = new T.Group(); g.position.set(s * 0.2, 0.36, 0); g.add(mesh([limb(0.032, 0.2), SHELL], [ball(0.046, 0, -0.22, 0), accent])); this.#body.add(g); return g; };
    this.#arms = [arm(-1), arm(1)];
    this.root.add(this.#wheel, this.#body);
    this.begin();
  }

  get #asleep(): boolean { return this.agent.state === 'finished' || this.agent.state === 'quiet'; }
  top(out: T.Vector3): T.Vector3 { this.#head.getWorldPosition(out).y += 0.5; return out; }
  protected show(act: Act): number { return act === 'wave' ? 3 : 6 + this.roll() * 8; }

  protected animate(dt: number): void {
    const t = this.time + (this.seed % 60);
    const s = (speed: number): number => Math.sin(t * speed);
    const nap = this.#asleep && !this.walking;
    const p = this.#pose.at;
    this.#pose.follow(nap ? { y: 0.17, lean: 0.06, headX: 0.36 + s(1.1) * 0.03, outL: 0.05, outR: 0.05 }
      : this.act === 'walk' ? { y: 0.22, lean: 0.2, headX: -0.14, armL: 0.5, armR: 0.5, outL: 0.2, outR: 0.2 }
        : this.act === 'wave' ? { y: 0.24 + Math.abs(s(5)) * 0.05, outR: 2.5 + s(10) * 0.3, outL: 0.3, headZ: s(5) * 0.14 }
          : this.act === 'type' ? { y: 0.22 + s(3) * 0.012, armL: -1.25 + s(13) * 0.22, armR: -1.25 + s(15) * 0.22, headX: 0.12, headY: s(1.3) * 0.3 }
            : { y: 0.24 + s(2.4) * 0.025, spin: s(0.8) * 0.4, headZ: s(1.4) * 0.16, headY: s(0.7) * 0.55, outL: 0.3, outR: 0.3 }, dt);
    this.#body.position.y = p.y;
    this.#body.rotation.set(p.lean, p.spin, p.sway);
    this.#arms[0].rotation.set(p.armL, 0, -p.outL); this.#arms[1].rotation.set(p.armR, 0, p.outR);
    const on = nap ? 0 : this.gaze.on;
    this.#head.rotation.set(p.headX * (1 - on) - this.gaze.tilt * on, p.headY * (1 - on) + this.gaze.turn * on, p.headZ, 'YXZ');
    if (this.walking) this.#wheel.rotation.x += dt * 7;
    this.#eyes.material = nap ? EYES.asleep : this.agent.state === 'needs_you' ? EYES.asking : EYES.awake;
    this.#eyes.scale.y = nap || this.shut ? 0.14 : 1;
  }

  dispose(): void { this.leave(); this.#body.traverse((o) => { if (o instanceof T.Mesh) o.geometry.dispose(); }); this.#wheel.geometry.dispose(); }
}
