import * as T from 'three';
import type { Food } from '../foods.ts';
import { ball, lump, type Piece, SOFT } from './lump.ts';

const seeds = (n: number, r: number, y: number): Piece[] => Array.from({ length: n }, (_, i): Piece => { const a = i * 2.4; return [ball(0.0042, Math.cos(a) * r * Math.sqrt(i / n), y, Math.sin(a) * r * Math.sqrt(i / n), 1.5, 0.6, 1), '#fff4d8']; });

/** As big as in real life, standing upright, with the zero point where a hand holds it. */
const SHAPE: Readonly<Record<Food, () => Piece[]>> = {
  tea: () => [[new T.CylinderGeometry(0.042, 0.035, 0.095, 20), '#ffffff'], [new T.CylinderGeometry(0.037, 0.037, 0.01, 20).translate(0, 0.044, 0), '#7a4322'], [new T.TorusGeometry(0.024, 0.006, 8, 16).translate(0.05, 0, 0), '#ffffff']],
  bread: () => [[ball(0.062, 0, 0.03, 0, 1, 0.42, 1), '#c98338'], [ball(0.058, 0, 0.018, 0, 1, 0.36, 1), '#eec27e'], ...seeds(16, 0.045, 0.054)],
  rice: () => [[new T.CylinderGeometry(0.062, 0.062, 0.042, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI).translate(0, 0.045, 0), '#fffdf6'], [ball(0.03, 0, 0.082, 0, 1, 1, 0.68), '#fffdf6'], [ball(0.03, -0.036, 0.026, 0, 1, 1, 0.68), '#fffdf6'], [ball(0.03, 0.036, 0.026, 0, 1, 1, 0.68), '#fffdf6'], [new T.BoxGeometry(0.05, 0.045, 0.052).translate(0, 0.018, 0), '#24382f']],
  ice: () => [[new T.ConeGeometry(0.032, 0.11, 18).rotateX(Math.PI).translate(0, 0, 0), '#d99a4e'], [ball(0.04, 0, 0.07, 0), '#ffb3c1'], [ball(0.034, 0, 0.112, 0), '#fff4dc'], [ball(0.011, 0, 0.148, 0), '#d8343f']],
};
export const foodShape = (food: Food): T.BufferGeometry => lump(...SHAPE[food]());

const SIP_EVERY = 3.4;
const LOW = { y: -0.3, z: -0.46 };
/** What is left after the last bite. */
const CRUMB = 0.35;
export const leftOf = (food: Food, eaten: number): number => (food === 'tea' ? 1 : 1 - (1 - CRUMB) * Math.min(1, Math.max(0, eaten)));

/** With your own eyes you do not see yourself, only what is in your hand. */
export class InHand {
  readonly mesh = new T.Mesh(foodShape('tea'), SOFT);
  #what: Food = 'tea';
  #time = 0;

  constructor() { this.mesh.visible = false; }
  show(what: Food | null, eaten = 0): void {
    if (what && what !== this.#what) { this.mesh.geometry.dispose(); this.mesh.geometry = foodShape(what); this.#what = what; this.#time = 0; }
    if (what && !this.mesh.visible) this.#time = 0;
    this.mesh.visible = what !== null;
    this.mesh.scale.setScalar(leftOf(this.#what, eaten));
  }
  update(dt: number): void {
    if (!this.mesh.visible) return;
    const isHeld = dt === 0; // paused, or no movement wanted: it is simply held
    this.#time += dt;
    const at = isHeld ? 0 : (this.#time % SIP_EVERY) / SIP_EVERY;
    const sip = Math.sin(Math.PI * T.MathUtils.clamp((at - 0.35) / 0.55, 0, 1)) ** 2;
    const rise = isHeld ? 1 : Math.min(1, this.#time / 0.5);
    this.mesh.position.set(0.17 * (1 - sip * 0.8), LOW.y - (1 - rise) * 0.2 + sip * 0.16, LOW.z + sip * 0.18);
    this.mesh.rotation.set(sip * (this.#what === 'tea' ? 0.75 : 0.35), 0.3, 0);
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}
