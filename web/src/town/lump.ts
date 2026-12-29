import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** One surface for every sculpted figure. The colours are in the shapes, so a whole body part is one draw. */
export const SOFT = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
export const SHINY = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.05 });

export type Piece = readonly [T.BufferGeometry, string];

/** Joins coloured shapes into one. */
export function lump(...pieces: readonly Piece[]): T.BufferGeometry {
  const color = new T.Color();
  const plain = pieces.map(([shape, paint]) => {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.deleteAttribute('uv');
    color.set(paint);
    const n = g.attributes.position!.count;
    g.setAttribute('color', new T.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => color.toArray()[i % 3]!), 3));
    return g;
  });
  const joined = mergeGeometries(plain);
  if (!joined) throw new Error('Could not join the shapes');
  plain.forEach((g) => g.dispose());
  return joined;
}

export const ball = (r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): T.BufferGeometry => new T.SphereGeometry(r, 22, 16).scale(sx, sy, sz).translate(x, y, z);
/** A round-ended stick that hangs down from its joint. */
export const limb = (r: number, long: number): T.BufferGeometry => new T.CapsuleGeometry(r, long, 6, 14).translate(0, -long / 2, 0);

/** A joint that follows its goal like a soft spring, with a hint of bounce. */
export class Springs<K extends string> {
  readonly at: Record<K, number>;
  readonly #speed: Record<K, number>;
  readonly #keys: readonly K[];
  constructor(keys: readonly K[], readonly stiff = 130, readonly damp = 17) {
    const zero = (): Record<K, number> => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
    this.#keys = keys; this.at = zero(); this.#speed = zero();
  }
  follow(goal: Readonly<Partial<Record<K, number>>>, dt: number): void {
    // Short steps keep the spring calm after a slow frame.
    const steps = Math.min(60, Math.max(1, Math.ceil(dt / 0.017)));
    const h = Math.min(dt / steps, 0.017);
    for (let i = 0; i < steps; i++) for (const k of this.#keys) {
      this.#speed[k] += ((goal[k] ?? 0) - this.at[k]) * this.stiff * h - this.#speed[k] * this.damp * h;
      this.at[k] += this.#speed[k] * h;
    }
  }
}
