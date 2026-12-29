import * as T from 'three';
import { HOUSE, PAVEMENT, ROAD, type TownPlan } from './plan.ts';
import { wind } from './blossoms.ts';
import { hillAt, shoreAt } from './land.ts';
import { dice } from './random.ts';

const PETALS = 130;
const BOX = { x: 26, y: 8, z: 26 } as const;
const TUFTS = 9000;
const REACH = 95;
const wrap = (n: number, size: number): number => ((((n + size / 2) % size) + size) % size) - size / 2;

/** Everything the wind moves in the calm town: petals in the air and high grass beside the path. */
export class Breeze {
  readonly group = new T.Group();
  readonly #petals = new T.InstancedMesh(new T.CircleGeometry(0.045, 6).scale(1, 0.62, 1), new T.MeshBasicMaterial({ color: '#f7c9cc', side: T.DoubleSide, fog: true }), PETALS);
  readonly #grass: T.InstancedMesh;
  readonly #time = wind;
  readonly #seeds: readonly { x: number; y: number; z: number; a: number; fall: number }[];
  readonly #helper = new T.Object3D();

  constructor(plan: TownPlan, readonly still: boolean) {
    const roll = dice(211);
    this.#seeds = Array.from({ length: PETALS }, () => ({ x: roll() * BOX.x, y: roll() * BOX.y, z: roll() * BOX.z, a: roll() * 6, fall: 0.25 + roll() * 0.3 }));
    this.#petals.frustumCulled = false;
    this.#petals.visible = false;
    this.#grass = this.#meadow(plan, roll);
    this.group.add(this.#petals, this.#grass);
  }

  #meadow(plan: TownPlan, roll: () => number): T.InstancedMesh {
    const blade = (lean: number, turn: number): number[] => {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      return [-0.05 * c, 0, -0.05 * s, 0.05 * c, 0, 0.05 * s, lean * s, 0.95, lean * c];
    };
    const shape = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([0, 1.3, 2.6, 3.9, 5.2].flatMap((a, i) => blade(0.12 + i * 0.04, a)), 3));
    // Lit like the ground below, so it reads as one soft field.
    shape.setAttribute('normal', new T.Float32BufferAttribute(Array.from({ length: 45 }, (_, i) => Number(i % 3 === 1)), 3));
    const paint = new T.MeshLambertMaterial({ side: T.DoubleSide });
    paint.onBeforeCompile = (shader) => {
      shader.uniforms.breeze = this.#time;
      shader.vertexShader = `uniform float breeze;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 root = instanceMatrix[3].xz;
        float gust = sin(breeze * 1.1 + root.x * 0.16 + root.y * 0.1) + 0.4 * sin(breeze * 2.7 + root.x * 0.7);
        transformed.x += gust * 0.13 * position.y * position.y;`);
    };
    const isPath = (x: number, z: number): boolean => Math.abs(x) < ROAD / 2 + 0.5 || plan.streets.some((s) => Math.abs(z - s.z) < ROAD / 2 + PAVEMENT + 0.3);
    const isHouse = (x: number, z: number): boolean => plan.houses.some((h) => Math.abs(x - h.x) < HOUSE.w / 2 + 0.6 && Math.abs(z - h.z) < HOUSE.d / 2 + 0.6);
    const field = new T.InstancedMesh(shape, paint, TUFTS);
    const colors = ['#dccb8e', '#c9c68c', '#ead9a2', '#b4bb86'].map((c) => new T.Color(c));
    const { garden } = plan;
    let n = 0;
    for (let i = 0; i < TUFTS * 3 && n < TUFTS; i++) {
      const [x, z] = [(roll() - 0.5) * 2 * REACH, plan.z0 - (garden ? 78 : 30) + roll() * (plan.z1 - plan.z0 + (garden ? 108 : 60))];
      // It grows in drifts, not evenly.
      if (isPath(x, z) || isHouse(x, z) || Math.sin(x * 0.21 + 1) + Math.sin(z * 0.27 + x * 0.08) < roll() * 1.6 - 1) continue;
      const isGarden = garden && z < garden.edge;
      if (isGarden && (Math.abs(x) < 3.4 || shoreAt(garden, { x, z }) < 1.12)) continue;
      this.#helper.position.set(x, isGarden ? Math.max(-0.06, hillAt(garden, { x, z })) - 0.03 : -0.06, z);
      this.#helper.rotation.set(0, roll() * 6, 0);
      const tall = (isGarden ? 0.34 : 0.55) + roll() * (isGarden ? 0.42 : 0.6);
      this.#helper.scale.set(isGarden ? 0.7 : 1, tall, isGarden ? 0.7 : 1);
      this.#helper.updateMatrix();
      field.setMatrixAt(n, this.#helper.matrix);
      field.setColorAt(n, colors[Math.floor(roll() * colors.length)]!);
      n += 1;
    }
    field.count = n;
    field.frustumCulled = false;
    return field;
  }

  /** `eye` is where you walk under the open sky. Inside a house, or from above, there are no petals. */
  update(dt: number, eye: T.Vector3 | null): void {
    if (this.still) return;
    this.#time.value += dt;
    const t = this.#time.value;
    this.#petals.visible = eye !== null;
    if (!eye) return;
    this.#seeds.forEach((s, i) => {
      const y = BOX.y - ((s.y + t * s.fall) % BOX.y);
      this.#helper.position.set(eye.x + wrap(s.x + t * 0.75 + Math.sin(t * 0.8 + s.a) * 0.5 - eye.x, BOX.x), y, eye.z + wrap(s.z + Math.sin(t * 0.5 + s.a) * 0.9 + t * 0.2 - eye.z, BOX.z));
      this.#helper.rotation.set(t * 1.1 + s.a, t * 0.7 + s.a * 2, s.a);
      this.#helper.scale.setScalar(1);
      this.#helper.updateMatrix();
      this.#petals.setMatrixAt(i, this.#helper.matrix);
    });
    this.#petals.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const mesh of [this.#petals, this.#grass]) { mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.dispose(); }
  }
}
