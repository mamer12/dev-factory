import * as T from 'three';
import { type Garden, shoreAt, WATER } from './land.ts';

/** Everything the pond shows upside down is on this layer. The rest is left out, so the mirror stays cheap. */
export const MIRRORED = 1;
const MIRROR = 640;
/** Further away than this nobody sees a reflection. */
const SEEN_FROM = 150;
export const DROPS = 6;

/** The pond: slow ripples, rings where petals land, the sky and the temple upside down, and the sun on it. */
export class Water {
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  readonly #mirror = new T.WebGLRenderTarget(MIRROR, MIRROR, { type: T.HalfFloatType });
  readonly #eye = new T.PerspectiveCamera();
  readonly #matrix = new T.Matrix4();
  readonly #center: T.Vector3;
  readonly #reach: T.Sphere;
  #frame = 0;

  constructor(g: Garden) {
    this.#center = new T.Vector3(0, WATER, g.pond.z);
    this.#reach = new T.Sphere(this.#center, g.pond.rx * 1.1);
    const u = T.UniformsUtils.merge([T.UniformsLib.fog, {
      time: { value: 0 }, mirrored: { value: 0 }, deep: { value: new T.Color('#2f6468') }, shallow: { value: new T.Color('#7fa99a') }, sky: { value: new T.Color() }, low: { value: new T.Color() },
      sun: { value: new T.Vector3(0, 1, 0) }, shine: { value: new T.Color() }, drops: { value: Array.from({ length: DROPS }, () => new T.Vector3(0, 0, -1)) },
    }]) as Record<string, T.IUniform>;
    u.mirror = { value: this.#mirror.texture };
    u.toMirror = { value: this.#matrix };
    const material = new T.ShaderMaterial({
      uniforms: u, fog: true,
      vertexShader: `uniform mat4 toMirror; varying vec4 seen; varying vec3 world; attribute float shore; varying float edge;
        #include <fog_pars_vertex>
        void main() {
          vec4 at = modelMatrix * vec4(position, 1.0);
          world = at.xyz; edge = shore; seen = toMirror * at;
          vec4 mvPosition = viewMatrix * at;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform float time; uniform float mirrored; uniform sampler2D mirror; uniform vec3 deep; uniform vec3 shallow; uniform vec3 sky; uniform vec3 low; uniform vec3 sun; uniform vec3 shine;
        uniform vec3 drops[${DROPS}]; varying vec4 seen; varying vec3 world; varying float edge;
        #include <common>
        #include <fog_pars_fragment>
        vec2 wave(vec2 p, vec2 dir, float often, float fast, float tall) { return dir * cos(dot(p, dir) * often + time * fast) * tall; }
        void main() {
          vec2 p = world.xz;
          float far = distance(cameraPosition, world);
          vec2 bend = p + 0.35 * vec2(sin(p.y * 0.9 + time * 0.3), cos(p.x * 0.8 - time * 0.24));
          vec2 n = wave(bend, vec2(0.86, 0.5), 2.3, 0.9, 0.022) + wave(bend, vec2(-0.44, 0.9), 3.7, 1.3, 0.017) + wave(bend, vec2(0.2, -0.98), 6.1, 1.9, 0.014) + wave(bend, vec2(-0.95, -0.3), 11.0, 2.6, 0.011);
          n *= 1.0 / (1.0 + far * 0.02);
          for (int i = 0; i < ${DROPS}; i++) {
            float age = drops[i].z;
            if (age < 0.0) continue;
            vec2 off = p - drops[i].xy;
            float d = length(off) + 0.001;
            float ring = d - age * 0.42;
            n += off / d * sin(ring * 26.0) * exp(-abs(ring) * 7.0) * exp(-age * 1.1) * 0.16;
          }
          vec3 normal = normalize(vec3(-n.x, 1.0, -n.y));
          vec3 view = normalize(cameraPosition - world);
          float glance = 0.16 + 0.84 * pow(1.0 - max(dot(normal, view), 0.0), 3.0);
          vec3 up = mix(low, sky, smoothstep(0.0, 0.5, reflect(-view, normal).y));
          vec2 uv = seen.xy / seen.w + n * 0.55;
          vec3 above = mix(up, texture2D(mirror, clamp(uv, 0.002, 0.998)).rgb, mirrored);
          vec3 body = mix(deep, shallow, smoothstep(0.72, 1.0, edge));
          vec3 color = mix(body, above, glance);
          vec3 half_ = normalize(view + sun);
          color += shine * (pow(max(dot(normalize(normal + vec3(-n.x, 0.0, -n.y) * 2.0), half_), 0.0), 420.0) * 5.0);
          // A thin line of foam where the water meets the stones.
          color = mix(color, vec3(0.93, 0.96, 0.92), 0.3 * smoothstep(0.965, 0.99, edge + 0.012 * sin(p.x * 3.0 + time) * sin(p.y * 2.6 - time * 0.7)));
          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new T.Mesh(surface(g), material);
    this.mesh.position.y = WATER;
    this.mesh.userData.own = true;
  }

  paint(sky: T.Color, low: T.Color, sun: T.Vector3, shine: T.Color, power: number): void {
    const u = this.mesh.material.uniforms;
    u.sky!.value.copy(sky); u.low!.value.copy(low); u.sun!.value.copy(sun); u.shine!.value.copy(shine).multiplyScalar(power / 3);
    u.deep!.value.set('#2f6468').lerp(low, 0.12).multiplyScalar(0.45 + power * 0.18);
    u.shallow!.value.set('#7fa99a').lerp(low, 0.2).multiplyScalar(0.45 + power * 0.18);
  }

  /** `drops` are x, z and the seconds since a petal landed there. */
  update(seconds: number, drops: readonly T.Vector3[]): void {
    const u = this.mesh.material.uniforms;
    u.time!.value = seconds;
    drops.forEach((d, i) => (u.drops!.value as T.Vector3[])[i]?.copy(d));
  }

  /** Draws the world upside down, from below the water. Every other frame is enough for something that ripples. */
  reflect(gl: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, isRich: boolean): void {
    const at = camera.getWorldPosition(new T.Vector3());
    const seen = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const isOn = isRich && at.y > WATER + 0.05 && at.distanceTo(this.#center) < SEEN_FROM && seen.intersectsSphere(this.#reach);
    this.mesh.material.uniforms.mirrored!.value = Number(isOn);
    if (!isOn || this.#frame++ % 2) return;
    const eye = this.#eye;
    const ahead = camera.getWorldDirection(new T.Vector3());
    const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new T.Quaternion()));
    eye.position.set(at.x, 2 * WATER - at.y, at.z);
    eye.up.set(-up.x, up.y, -up.z);
    eye.lookAt(at.x + ahead.x, 2 * WATER - at.y - ahead.y, at.z + ahead.z);
    eye.layers.set(MIRRORED);
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    this.#matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    // Nothing below the water may stand in front of it, so the picture starts at the surface.
    const plane = new T.Plane(new T.Vector3(0, 1, 0), -WATER).applyMatrix4(eye.matrixWorldInverse);
    const cut = new T.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const m = eye.projectionMatrix.elements;
    const q = new T.Vector4((Math.sign(cut.x) + m[8]!) / m[0]!, (Math.sign(cut.y) + m[9]!) / m[5]!, -1, (1 + m[10]!) / m[14]!);
    cut.multiplyScalar(2 / cut.dot(q));
    [m[2], m[6], m[10], m[14]] = [cut.x, cut.y, cut.z + 1, cut.w];
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    const before = gl.getRenderTarget();
    // This view sees only the garden. If it drew the shadows, the houses would lose theirs.
    const isDue = gl.shadowMap.needsUpdate;
    gl.shadowMap.needsUpdate = false;
    gl.setRenderTarget(this.#mirror);
    gl.clear();
    gl.render(scene, eye);
    gl.setRenderTarget(before);
    gl.shadowMap.needsUpdate = isDue;
  }

  dispose(): void { this.#mirror.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** A flat lake with the distance to the shore in every corner. */
function surface(g: Garden): T.BufferGeometry {
  const [RINGS, SIDES] = [10, 96];
  const at: number[] = []; const shore: number[] = []; const index: number[] = [];
  for (let r = 0; r <= RINGS; r++) for (let i = 0; i <= SIDES; i++) {
    const a = (i / SIDES) * Math.PI * 2;
    const p = { x: Math.cos(a) * g.pond.rx, z: Math.sin(a) * g.pond.rz };
    const out = 1 / shoreAt(g, { x: p.x, z: g.pond.z + p.z });
    const far = (r / RINGS) ** 0.7 * 1.06;
    at.push(p.x * out * far, 0, g.pond.z + p.z * out * far); shore.push(far);
    if (r && i) { const [b, c] = [r * (SIDES + 1) + i, (r - 1) * (SIDES + 1) + i]; index.push(b, b - 1, c, c, b - 1, c - 1); }
  }
  return new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(at, 3)).setAttribute('shore', new T.Float32BufferAttribute(shore, 1)).setIndex(index);
}
