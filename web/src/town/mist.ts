import * as T from 'three';
import type { Garden } from './land.ts';

/** Thin veils over the water and at the foot of the hill, and light that falls through the trees in soft beams. */

const VEIL = `varying vec2 spot; varying float far; varying vec3 world;
  uniform vec3 tint; uniform float time; uniform float strength;`;

export class Mist {
  readonly group = new T.Group();
  readonly #veils: T.InstancedMesh<T.PlaneGeometry, T.ShaderMaterial>;
  readonly #rays: T.InstancedMesh<T.PlaneGeometry, T.ShaderMaterial>;

  constructor(g: Garden) {
    // x, height, z from the edge, width, tall
    const veils = [[-14, 1.2, -36, 34, 4.4], [15, 1.1, -39, 36, 4], [-3, 1.3, -45, 42, 5], [-24, 2.6, -55, 40, 7], [25, 2.8, -58, 44, 7.5], [-16, 6, -70, 42, 8], [19, 7, -74, 42, 8.5], [0, 12.6, -101, 60, 9]] as const;
    this.#veils = sheet(veils.length, {
      vertexShader: `${VEIL} attribute vec3 at; attribute vec2 size;
        void main() {
          spot = uv; vec3 middle = at + vec3(sin(time * 0.05 + at.z) * 3.0, 0.0, 0.0);
          vec3 side = normalize(vec3(cameraPosition.z - middle.z, 0.0, middle.x - cameraPosition.x));
          world = middle + side * position.x * size.x + vec3(0.0, position.y * size.y, 0.0);
          far = distance(cameraPosition, world);
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: `${VEIL}
        void main() {
          vec2 p = spot * 2.0 - 1.0;
          float soft = pow(max(1.0 - p.x * p.x, 0.0), 1.6) * smoothstep(0.0, 0.45, spot.y) * pow(1.0 - spot.y, 1.2) * 2.2;
          float drift = 0.62 + 0.24 * sin(world.x * 0.21 + time * 0.16 + sin(world.y * 0.8)) + 0.14 * sin(world.x * 0.53 - time * 0.1 + world.y);
          gl_FragColor = vec4(tint, clamp(soft * drift, 0.0, 1.0) * strength * smoothstep(5.0, 16.0, far));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    veils.forEach(([x, y, z, w, h], i) => this.#place(this.#veils, i, [x, y, g.edge + z], [w, h]));
    const rays = [[-9, 7, -48, 2.4, 22], [-6, 8, -53, 1.5, 24], [7, 9, -52, 2, 24], [10.5, 10, -58, 3, 26], [-13, 11, -62, 2.6, 26], [4.5, 13, -68, 1.7, 26], [15, 7, -46, 2.2, 22]] as const;
    this.#rays = sheet(rays.length, {
      blending: T.AdditiveBlending,
      vertexShader: `${VEIL} attribute vec3 at; attribute vec2 size; uniform vec3 sun;
        void main() {
          spot = uv; vec3 side = normalize(cross(sun, cameraPosition - at));
          // Wider where it reaches the ground.
          world = at + sun * position.y * size.y + side * position.x * size.x * (1.6 - uv.y);
          far = distance(cameraPosition, world);
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: `${VEIL}
        void main() {
          float across = spot.x * 2.0 - 1.0;
          float soft = pow(max(1.0 - across * across, 0.0), 2.0) * smoothstep(0.0, 0.35, spot.y) * smoothstep(1.0, 0.55, spot.y);
          float breath = 0.75 + 0.25 * sin(time * 0.23 + world.x * 0.4);
          gl_FragColor = vec4(tint, soft * breath * strength * smoothstep(3.0, 14.0, far));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }, { sun: { value: new T.Vector3(0, 1, 0) } });
    rays.forEach(([x, y, z, w, h], i) => this.#place(this.#rays, i, [x, y, g.edge + z], [w, h]));
    this.group.add(this.#veils, this.#rays);
  }

  #place(mesh: T.InstancedMesh, i: number, at: readonly number[], size: readonly number[]): void {
    (mesh.geometry.attributes.at as T.InstancedBufferAttribute).set(at, i * 3);
    (mesh.geometry.attributes.size as T.InstancedBufferAttribute).set(size, i * 2);
  }

  paint(haze: T.Color, sun: T.Vector3, light: T.Color, power: number): void {
    const [veil, ray] = [this.#veils.material.uniforms, this.#rays.material.uniforms];
    veil.tint!.value.copy(haze).lerp(new T.Color('#ffffff'), 0.25);
    veil.strength!.value = 0.44;
    ray.tint!.value.copy(light);
    ray.sun!.value.copy(sun).setY(Math.max(sun.y, 0.42)).normalize();
    ray.strength!.value = 0.055 * power;
  }

  update(seconds: number): void { for (const m of [this.#veils, this.#rays]) m.material.uniforms.time!.value = seconds; }
  dispose(): void { for (const m of [this.#veils, this.#rays]) { m.geometry.dispose(); m.material.dispose(); m.dispose(); } }
}

function sheet(count: number, shader: T.ShaderMaterialParameters, more: Record<string, T.IUniform> = {}): T.InstancedMesh<T.PlaneGeometry, T.ShaderMaterial> {
  const shape = new T.PlaneGeometry(1, 1);
  shape.setAttribute('at', new T.InstancedBufferAttribute(new Float32Array(count * 3), 3));
  shape.setAttribute('size', new T.InstancedBufferAttribute(new Float32Array(count * 2), 2));
  const uniforms = { tint: { value: new T.Color() }, time: { value: 0 }, strength: { value: 0 }, ...more };
  const mesh = new T.InstancedMesh(shape, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms, ...shader }), count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.userData.own = true;
  return mesh;
}
