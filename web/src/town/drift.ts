import * as T from 'three';
import { type Garden, shoreAt, WATER } from './land.ts';
import { DROPS } from './water.ts';

const PETALS = 1500;
const LIFE = 34;
/** Part of its life a petal is in the air. After that it floats. */
const FALLS = 0.34;
const HIGH = 9;
/** Seconds until the rings of one petal are gone. */
const RINGS_FOR = 3.2;
const WINDS = 5.5;

/** Petals that sail down over the pond, touch it and float on. The graphics card moves them, so many cost nothing. */
export class Drift {
  readonly mesh: T.InstancedMesh<T.BufferGeometry, T.ShaderMaterial>;
  readonly #land: { x: number; z: number; seed: number }[] = [];
  readonly drops = Array.from({ length: DROPS }, () => new T.Vector3(0, 0, -1));

  constructor(g: Garden, roll: () => number) {
    const seeds = new Float32Array(PETALS * 4);
    for (let i = 0; i < PETALS;) {
      const p = { x: (roll() * 2 - 1) * g.pond.rx, z: g.pond.z + (roll() * 2 - 1) * g.pond.rz };
      if (shoreAt(g, p) > 0.93) continue;
      const seed = roll();
      seeds.set([p.x, p.z, seed, roll()], i * 4);
      this.#land.push({ ...p, seed });
      i += 1;
    }
    const shape = new T.CircleGeometry(0.06, 6).scale(1, 0.62, 1).rotateX(-Math.PI / 2);
    shape.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4));
    const material = new T.ShaderMaterial({
      side: T.DoubleSide, fog: true,
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), time: { value: 0 }, light: { value: new T.Color('#ffffff') } },
      vertexShader: `uniform float time; attribute vec4 seed; varying float tint;
        #include <fog_pars_vertex>
        mat2 turn(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
        void main() {
          float age = fract(time / ${LIFE.toFixed(1)} + seed.z);
          float air = 1.0 - min(age / ${FALLS}, 1.0);
          float rest = max(age - ${FALLS}, 0.0) * ${LIFE.toFixed(1)};
          float wild = seed.w * 40.0;
          vec3 p = position;
          float flat_ = smoothstep(0.0, 0.03, air);
          p.yz = turn(flat_ * (time * 1.7 + wild)) * p.yz;
          p.xy = turn(flat_ * (time * 1.1 + wild * 2.0)) * p.xy;
          p.xz = turn(wild + rest * 0.05) * p.xz;
          // It grows out of nothing high up, and sinks at the end.
          p *= smoothstep(0.0, 0.02, age) * (1.0 - smoothstep(0.95, 1.0, age)) * (0.8 + seed.w * 0.6);
          float sway = air * 3.0;
          vec3 at = vec3(seed.x - air * ${WINDS.toFixed(1)} + sin(time * 0.9 + wild) * min(sway, 0.7), ${(WATER + 0.012).toFixed(3)} + air * ${HIGH.toFixed(1)}, seed.y + sin(time * 0.6 + wild * 1.3) * min(sway, 0.9));
          at.x += sin(rest * 0.13 + wild) * 0.25 * min(rest, 1.0);
          tint = seed.w;
          vec4 mvPosition = viewMatrix * vec4(at + p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform vec3 light; varying float tint;
        #include <fog_pars_fragment>
        void main() { gl_FragColor = vec4(mix(vec3(0.95, 0.52, 0.6), vec3(1.0, 0.83, 0.86), tint) * light, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new T.InstancedMesh(shape, material, PETALS);
    this.mesh.frustumCulled = false;
    this.mesh.userData = { own: true, all: PETALS };
  }

  paint(light: T.Color): void { this.mesh.material.uniforms.light!.value.copy(light); }

  update(seconds: number): void {
    this.mesh.material.uniforms.time!.value = seconds;
    // Rings on the water belong to petals that came down a moment ago.
    for (const d of this.drops) d.set(0, 0, -1);
    for (const p of this.#land) {
      const ago = ((seconds / LIFE + p.seed) % 1 - FALLS) * LIFE;
      if (ago >= 0 && ago < RINGS_FOR) this.drops[Math.floor(p.seed * 997) % DROPS]!.set(p.x, p.z, ago);
    }
  }

  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}
