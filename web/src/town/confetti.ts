import * as T from 'three';

const PIECES = 150;
const SECONDS = 3.4;
const COLOURS = ['#ff6b52', '#ffc843', '#2bb673', '#3f7cf4', '#9a6bff', '#ff9ec4'].map((c) => new T.Color(c));
const FALL = 1.5;

interface Piece { at: T.Vector3; go: T.Vector3; spin: T.Vector3; turn: T.Euler }
const spread = (n: number): number => (Math.random() - 0.5) * 2 * n;

/** A handful of paper thrown in the air when finished work is accepted. It cleans up after itself. */
export class Confetti {
  readonly mesh = new T.InstancedMesh(new T.PlaneGeometry(0.05, 0.075), new T.MeshBasicMaterial({ side: T.DoubleSide, toneMapped: false, fog: false }), PIECES);
  readonly #helper = new T.Object3D();
  #pieces: Piece[] = [];
  #size = 1;
  #time = SECONDS;

  constructor() {
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < PIECES; i++) this.mesh.setColorAt(i, COLOURS[i % COLOURS.length]!);
  }

  /** `size` 1 is for someone standing in front of it. */
  throw(from: T.Vector3, size: number): void {
    this.#size = size;
    this.#time = 0;
    this.#pieces = Array.from({ length: PIECES }, () => ({
      at: from.clone().add(new T.Vector3(spread(0.2), 0, spread(0.2)).multiplyScalar(size)),
      go: new T.Vector3(spread(1.5), 1.6 + Math.random() * 1.9, spread(1.5)).multiplyScalar(size),
      spin: new T.Vector3(spread(7), spread(7), spread(7)), turn: new T.Euler(spread(3), spread(3), spread(3)),
    }));
    this.mesh.visible = true;
  }

  /** True while there is still paper in the air. */
  update(dt: number): boolean {
    if (!this.mesh.visible) return false;
    this.#time += dt;
    if (this.#time >= SECONDS) { this.mesh.visible = false; this.#pieces = []; return true; }
    const small = this.#size * Math.min(1, (SECONDS - this.#time) / 0.7);
    const drag = Math.exp(-dt * 1.7);
    this.#pieces.forEach(({ at, go, spin, turn }, i) => {
      go.multiplyScalar(drag);
      go.y -= FALL * this.#size * dt;
      at.addScaledVector(go, dt);
      turn.set(turn.x + spin.x * dt, turn.y + spin.y * dt, turn.z + spin.z * dt);
      this.#helper.position.copy(at);
      this.#helper.rotation.copy(turn);
      this.#helper.scale.setScalar(small);
      this.#helper.updateMatrix();
      this.mesh.setMatrixAt(i, this.#helper.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }

  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}
