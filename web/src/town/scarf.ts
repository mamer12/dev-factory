import * as T from 'three';

const LINKS = 15;
const LINK = 0.115;
const WIDE = 0.062;
const WIND = { x: 2.6, z: 1.1 } as const;
const PULL = 2.1;
const DRAG = 0.965;
/** Fixed small steps, so it hangs the same on a slow and a fast screen. */
const STEP = 1 / 90;

/** A long scarf that trails behind you. A chain of points pulled by its own weight and the wind. */
export class Scarf {
  readonly mesh: T.Mesh;
  readonly #at = Array.from({ length: LINKS }, () => new T.Vector3());
  readonly #was = Array.from({ length: LINKS }, () => new T.Vector3());
  readonly #shape = new T.BufferGeometry();
  #time = 0;
  #rest = 0;
  #isNew = true;

  constructor(color: string) {
    this.#shape.setAttribute('position', new T.BufferAttribute(new Float32Array(LINKS * 6), 3));
    this.#shape.setIndex(Array.from({ length: LINKS - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    this.mesh = new T.Mesh(this.#shape, new T.MeshStandardMaterial({ color, side: T.DoubleSide, roughness: 0.85, emissive: color, emissiveIntensity: 0.12 }));
    this.mesh.frustumCulled = false;
  }

  /** `neck` in the world, `back` which way is behind you, `ground` what it cannot fall through. */
  update(dt: number, neck: T.Vector3, back: T.Vector3, ground: number, isJump: boolean): void {
    // Standing still in time, with less motion: it hangs where you are.
    if (this.#isNew || isJump || dt === 0) { this.#at.forEach((p, i) => { p.copy(neck).addScaledVector(back, i * LINK * 0.6); p.y -= i * LINK * 0.75; this.#was[i]!.copy(p); }); this.#isNew = false; }
    this.#rest = Math.min(0.1, this.#rest + dt);
    for (; this.#rest >= STEP; this.#rest -= STEP) this.#step(neck, back, ground);
    this.#weave();
  }

  #step(neck: T.Vector3, back: T.Vector3, ground: number): void {
    this.#time += STEP;
    for (let i = 1; i < LINKS; i++) {
      const [p, was] = [this.#at[i]!, this.#was[i]!];
      const gust = 1 + 0.8 * Math.sin(this.#time * 2.3 - i * 0.55) + 0.35 * Math.sin(this.#time * 5.1 + i);
      const next = p.clone().addScaledVector(p.clone().sub(was), DRAG);
      next.x += WIND.x * gust * STEP * STEP;
      next.z += WIND.z * gust * STEP * STEP;
      next.y -= (PULL - Math.sin(this.#time * 3.1 - i * 0.7) * 1.7) * STEP * STEP;
      // It stays off your back.
      next.addScaledVector(back, 1.9 * STEP * STEP);
      next.y = Math.max(ground + 0.05, next.y);
      was.copy(p);
      p.copy(next);
    }
    this.#at[0]!.copy(neck);
    for (let k = 0; k < 4; k++) for (let i = 1; i < LINKS; i++) {
      const [a, b] = [this.#at[i - 1]!, this.#at[i]!];
      const way = b.clone().sub(a);
      const off = way.length() - LINK;
      way.normalize().multiplyScalar(off * (i === 1 ? 1 : 0.5));
      if (i > 1) a.add(way);
      b.sub(way);
    }
  }

  #weave(): void {
    const out = this.#shape.attributes.position as T.BufferAttribute;
    const side = new T.Vector3();
    this.#at.forEach((p, i) => {
      const along = this.#at[Math.min(LINKS - 1, i + 1)]!.clone().sub(this.#at[Math.max(0, i - 1)]!);
      side.set(-along.z, 0.35 * Math.sin(this.#time * 2 + i * 0.5) * along.length(), along.x).normalize().multiplyScalar(WIDE * (0.75 + 0.35 * (i / LINKS)));
      out.setXYZ(i * 2, p.x + side.x, p.y + side.y + 0.03, p.z + side.z);
      out.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y - 0.03, p.z - side.z);
    });
    out.needsUpdate = true;
    this.#shape.computeVertexNormals();
  }

  dispose(): void { this.mesh.removeFromParent(); this.#shape.dispose(); (this.mesh.material as T.Material).dispose(); }
}
