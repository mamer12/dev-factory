import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ball, lump, type Piece, SHINY } from './lump.ts';
import { ROAD, type TownPlan } from './plan.ts';
import { dice } from './random.ts';

const PAINTS = ['#ff7d68', '#25bfae', '#ffc843', '#5590ff', '#ffffff', '#a877f0'] as const;
const END = 150;
const PER_STREET = 5;

const soft = (w: number, h: number, d: number, x: number, y: number, z: number, r: number): T.BufferGeometry => new RoundedBoxGeometry(w, h, d, 4, r).translate(x, y, z);

/** A small round car that looks along +x. */
function car(paint: string): T.Mesh {
  const wheels = [-0.95, 0.95].flatMap((x) => [-0.72, 0.72].flatMap((z): Piece[] => [
    [new T.CylinderGeometry(0.31, 0.31, 0.24, 20).rotateX(Math.PI / 2).translate(x, 0.31, z), '#2b3150'], [new T.CylinderGeometry(0.15, 0.15, 0.26, 16).rotateX(Math.PI / 2).translate(x, 0.31, z), '#ffffff']]));
  return new T.Mesh(lump([soft(3.1, 0.68, 1.5, 0, 0.62, 0, 0.28), paint], [soft(1.75, 0.66, 1.3, -0.15, 1.16, 0, 0.26), '#8cc7f3'], [soft(1.5, 0.12, 1.2, -0.15, 1.47, 0, 0.06), paint],
    ...[-0.45, 0.45].flatMap((z): Piece[] => [[ball(0.11, 1.52, 0.68, z, 0.5, 1, 1), '#fff6cf'], [ball(0.09, -1.53, 0.68, z, 0.5, 1, 1), '#e8434f']]), ...wheels), SHINY);
}

/** A few cars so the streets are alive. */
export class Traffic {
  readonly group = new T.Group();
  readonly #cars: { mesh: T.Mesh; dir: 1 | -1; speed: number }[];

  constructor(plan: TownPlan) {
    const roll = dice(77);
    this.#cars = plan.streets.flatMap(({ z }, s) => Array.from({ length: PER_STREET }, (_, i) => {
      const dir = i % 2 ? 1 : -1;
      const mesh = car(PAINTS[(i + s) % PAINTS.length]!);
      mesh.position.set(-END + ((i + roll() * 0.6) / PER_STREET) * END * 2, 0.02, z + dir * (ROAD / 4));
      mesh.rotation.y = dir === 1 ? 0 : Math.PI;
      this.group.add(mesh);
      return { mesh, dir, speed: 4.6 } as const;
    }));
  }

  /** Cars stop for a visitor who stands in the road. */
  update(dt: number, eye: T.Vector3 | null): void {
    for (const c of this.#cars) {
      const { position: at } = c.mesh;
      const ahead = eye && eye.y < 3 && Math.abs(eye.z - at.z) < 1.7 ? (eye.x - at.x) * c.dir : -1;
      const pace = ahead > 0 && ahead < 9 ? Math.max(0, (ahead - 3.4) / 5.6) : 1;
      at.x += c.dir * c.speed * pace * dt;
      if (Math.abs(at.x) > END) at.x = -c.dir * END;
      at.y = 0.02 + Math.abs(Math.sin(at.x * 1.7)) * 0.02 * pace;
    }
  }

  dispose(): void { this.group.removeFromParent(); this.#cars.forEach((c) => c.mesh.geometry.dispose()); }
}
