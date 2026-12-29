import * as T from 'three';
import { type Avatar, AvatarAnimator, attachToHand, clipProps, type Grip } from 'rocketbox-threejs';
import type { Agent } from '../../../shared/types.ts';
import type { Act, Body } from './cast.ts';
import { FADE, Figure } from './figure.ts';
import { foodShape, leftOf } from './food.ts';
import { SOFT } from './lump.ts';
import type { Spot } from './plan.ts';
import type { Me } from './me.ts';
import { wearOn } from './outfit.ts';
import { material } from './textures.ts';

const SEAT_TOP = 0.47;
/** Hips sit this far above the cushion. */
const HIPS_OVER_SEAT = 0.1;

const THINGS: Readonly<Record<Grip, () => T.Mesh>> = {
  phone: () => new T.Mesh(new T.BoxGeometry(0.07, 0.14, 0.008), material('blackPlastic')),
  phone_screen: () => new T.Mesh(new T.BoxGeometry(0.07, 0.14, 0.008), material('blackPlastic')),
  cup: () => new T.Mesh(new T.CylinderGeometry(0.036, 0.031, 0.095, 18), material('ceramic')),
  paper: () => new T.Mesh(new T.BoxGeometry(0.22, 0.3, 0.008), material('whitePaint')),
  pen: () => new T.Mesh(new T.CylinderGeometry(0.004, 0.004, 0.14, 6), material('blackPlastic')),
};

const V = new T.Vector3();
const Q = new T.Quaternion();
const P = new T.Quaternion();
const E = new T.Euler(0, 0, 0, 'YXZ');

const HINGE = new T.Vector3(0, 0, 1);
/** Every knee, hip and elbow of these bodies bends around the same own axis. */
const JUMP_POSE = [['Bip01 L Thigh', 0.6], ['Bip01 L Calf', -0.95], ['Bip01 R Thigh', 0.15], ['Bip01 R Calf', -0.6], ['Bip01 L Forearm', -0.4], ['Bip01 R Forearm', -0.4]] as const;

/** A realistic body with recorded human movement. */
export class Person extends Figure {
  readonly #avatar: Avatar;
  readonly #anim: AvatarAnimator;
  readonly #moves: Body['moves'];
  readonly #head: T.Bone | undefined;
  readonly #neck: T.Bone | undefined;
  readonly #limbs: readonly (readonly [T.Bone, number])[];
  readonly #shift = new T.Vector3();
  readonly #shiftTo = new T.Vector3();
  #holding: (() => void)[] = [];
  #meal: T.Mesh | null = null;
  #steps: { action: T.AnimationAction; speed: number } | null = null;

  constructor(agent: Agent, source: Body, spot: Spot) {
    super(agent, spot);
    this.#avatar = source.avatar.clone();
    this.#moves = source.moves;
    this.#anim = new AvatarAnimator(this.#avatar, { fade: FADE });
    this.#head = this.#avatar.getBone('Bip01 Head');
    this.#neck = this.#avatar.getBone('Bip01 Neck');
    this.#limbs = JUMP_POSE.flatMap(([name, turn]) => { const bone = this.#avatar.getBone(name); return bone ? [[bone, turn] as const] : []; });
    this.root.add(this.#avatar.scene);
    this.begin();
    this.#shift.copy(this.#shiftTo);
  }

  top(out: T.Vector3): T.Vector3 { return this.#head ? this.#head.getWorldPosition(out).add(V.set(0, 0.3, 0)) : this.root.getWorldPosition(out).add(V.set(0, 1.9, 0)); }

  protected show(act: Act, fade: number): number {
    const move = this.#moves.get(act);
    if (!move) return 5;
    const action = this.#anim.play(move.clip, { loop: move.loop, inPlace: act === 'walk', fade, timeScale: act === 'walk' ? this.pace / move.speed : 0.94 + (this.seed % 13) / 100 });
    this.#steps = act === 'walk' ? { action, speed: move.speed } : null;
    if (move.loop && fade === 0) action.time = this.roll() * move.clip.duration;
    this.#shiftTo.set(0, 0, 0);
    if (move.seated) this.#shiftTo.set(-move.hips.x, SEAT_TOP + HIPS_OVER_SEAT - move.hips.y, -move.hips.z);
    this.#holding.forEach((drop) => drop());
    this.#clearMeal();
    this.#holding = clipProps(move.holds).map(({ hand, grip }) => attachToHand(this.#avatar, act === 'eat' ? this.#plate() : THINGS[grip](), hand, grip));
    return move.loop ? 9 + this.roll() * 16 : move.clip.duration - fade;
  }

  /** Inside a group, because the hand has its own idea of size. */
  #plate(): T.Group { this.#meal = new T.Mesh(foodShape(this.food), SOFT); return new T.Group().add(this.#meal); }
  #clearMeal(): void { this.#meal?.geometry.dispose(); this.#meal = null; }

  protected animate(dt: number): void {
    this.#meal?.scale.setScalar(leftOf(this.food, this.eaten));
    this.#shift.lerp(this.#shiftTo, Math.min(1, dt * 7));
    this.#avatar.scene.position.copy(this.#shift);
    if (this.#steps) this.#steps.action.timeScale = (this.pace / this.#steps.speed) * (1 - 0.85 * this.air);
    this.#anim.update(dt);
    this.#tuck();
    const shut = Number(this.shut);
    const smile = 0.12 + this.gaze.on * 0.45;
    for (const [name, value] of [['AK_09_EyeBlinkLeft', shut], ['AK_10_EyeBlinkRight', shut], ['AK_44_MouthSmileLeft', smile], ['AK_45_MouthSmileRight', smile]] as const) this.#avatar.setMorph(name, value);
    this.#turnHead();
  }

  /** Knees up in a jump, on top of the step you were taking. */
  #tuck(): void {
    if (this.air < 0.01) return;
    for (const [bone, turn] of this.#limbs) bone.quaternion.multiply(Q.setFromAxisAngle(HINGE, turn * this.air));
  }

  /** Turns the head on top of whatever the body does, as far as a neck goes. */
  #turnHead(): void {
    const { on, turn, tilt } = this.gaze;
    if (!this.#head || !this.#neck || on < 0.01) return;
    this.root.updateMatrixWorld(true);
    const facing = this.root.getWorldQuaternion(new T.Quaternion());
    for (const [bone, part] of [[this.#neck, 0.4], [this.#head, 0.6]] as const) {
      // Turn in the body's own frame: undo the body, turn, redo it.
      Q.setFromEuler(E.set(-tilt * part * on, turn * part * on, 0));
      Q.premultiply(facing).multiply(P.copy(facing).invert());
      bone.parent!.getWorldQuaternion(P);
      bone.quaternion.premultiply(P).premultiply(Q).premultiply(P.invert());
      bone.updateMatrixWorld(true);
    }
  }

  #undress: () => void = () => {};
  #wears = '';
  /** Your own clothes, height and what is on your head. */
  wear(me: Me, bodyName: string): void {
    this.root.scale.setScalar(me.height);
    const wears = JSON.stringify([me.outfit, me.hat, me.glasses, me.headphones]);
    if (wears === this.#wears) return;
    this.#wears = wears;
    this.#undress();
    this.#undress = wearOn(this.#avatar, me, bodyName);
  }

  dispose(): void {
    this.#undress();
    this.#holding.forEach((drop) => drop());
    this.#clearMeal();
    this.#anim.dispose();
    this.leave();
    this.#avatar.dispose();
  }
}
