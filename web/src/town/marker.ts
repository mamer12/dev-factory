import * as T from 'three';
import type { Point } from './plan.ts';

/** A ring on the ground where you are walking to. */
export class Marker {
  readonly mesh = new T.Mesh(new T.RingGeometry(0.2, 0.27, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false, fog: false, toneMapped: false }));
  #time = 0;
  constructor() { this.mesh.visible = false; }
  show(dt: number, at: Point | null, height: number, still: boolean): void {
    this.mesh.visible = at !== null;
    if (!at) { this.#time = 0; return; }
    this.#time += dt;
    this.mesh.position.set(at.x, height + 0.035, at.z);
    this.mesh.scale.setScalar(still ? 1 : 1 + 0.16 * Math.cos(this.#time * 5));
  }
  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.removeFromParent(); }
}
