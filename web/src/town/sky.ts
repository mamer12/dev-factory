import * as T from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import type { Look } from './looks.ts';
import { lump, type Piece } from './lump.ts';
import { dice } from './random.ts';

const RADIUS = 700;

export interface Dome { mesh: T.Mesh; /** Hides the sun's bright dot while the sky is used as a light. */ sunDot: (on: boolean) => void; update: (dt: number) => void; /** A painted sky can change its colours and move its sun. */ paint?: (sky: readonly [T.Color, T.Color, T.Color], sun: T.Vector3, glow: T.Color) => void }

function simulated(from: T.Vector3): Dome {
  const sky = new Sky();
  sky.scale.setScalar(800);
  const u = sky.material.uniforms as Record<string, T.IUniform>;
  u.sunPosition!.value.copy(from);
  u.rayleigh!.value = 1.3; u.mieCoefficient!.value = 0.004; u.cloudCoverage!.value = 0.46; u.cloudDensity!.value = 0.5;
  return { mesh: sky, sunDot: (on) => { u.showSunDisc!.value = Number(on); }, update: (dt) => { u.time!.value += dt * 3; } };
}

const STARS = 700;
const MOON_FAR = 640;

/** A scatter of stars and a moon where the light comes from. */
function nightLights(from: T.Vector3, isGraded: boolean): { stars: T.Points; moon: T.Mesh } {
  const roll = dice(61);
  const at = new Float32Array(STARS * 3);
  for (let i = 0; i < STARS; i++) {
    const up = 0.06 + roll() * 0.94;
    const a = roll() * Math.PI * 2;
    const flat = Math.sqrt(1 - up * up);
    at.set([Math.cos(a) * flat * MOON_FAR, up * MOON_FAR, Math.sin(a) * flat * MOON_FAR], i * 3);
  }
  const shape = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(at, 3));
  const stars = new T.Points(shape, new T.PointsMaterial({ color: '#dfe7ff', size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0.8, fog: false, depthWrite: false }));
  const moon = new T.Mesh(new T.CircleGeometry(17, 40), new T.MeshBasicMaterial({ color: '#fbf3dc', fog: false, toneMapped: isGraded }));
  moon.position.copy(from).multiplyScalar(MOON_FAR - 10);
  moon.lookAt(0, 0, 0);
  return { stars, moon };
}

function painted([top, middle, low]: readonly [string, string, string], from: T.Vector3 | null, sun: { at: T.Vector3; color: string } | null, isGraded: boolean): Dome {
  const material = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new T.Color(top) }, middle: { value: new T.Color(middle) }, low: { value: new T.Color(low) }, sun: { value: sun?.at.clone() ?? new T.Vector3(0, -1, 0) }, glow: { value: new T.Color(sun?.color ?? '#000') }, disc: { value: Number(sun !== null) } },
    vertexShader: 'varying vec3 dir; void main() { dir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 middle; uniform vec3 low; uniform vec3 sun; uniform vec3 glow; uniform float disc; varying vec3 dir;
      void main() { float h = max(normalize(dir).y, 0.0); vec3 c = mix(low, middle, smoothstep(0.0, 0.26, h)); c = mix(c, top, smoothstep(0.18, 0.75, h));
        float near = max(dot(normalize(dir), sun), 0.0);
        c = mix(c, glow, 0.55 * pow(near, 7.0) + 0.35 * pow(near, 60.0));
        c += disc * glow * 1.6 * smoothstep(0.99905, 0.9993, near);
        gl_FragColor = vec4(c, 1.0);
      ${isGraded ? '#include <tonemapping_fragment>' : ''}
      #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(new T.SphereGeometry(RADIUS, 32, 20), material);
  const u = material.uniforms as { top: T.IUniform<T.Color>; middle: T.IUniform<T.Color>; low: T.IUniform<T.Color>; sun: T.IUniform<T.Vector3>; glow: T.IUniform<T.Color>; disc: T.IUniform<number> };
  if (!from) {
    return {
      mesh, update: () => undefined, sunDot: (on) => { u.disc.value = Number(on && sun !== null); },
      paint: (sky, at, glow) => { u.top.value.copy(sky[0]); u.middle.value.copy(sky[1]); u.low.value.copy(sky[2]); u.sun.value.copy(at); u.glow.value.copy(glow); },
    };
  }
  const { stars, moon } = nightLights(from, isGraded);
  mesh.add(stars, moon);
  return { mesh, sunDot: (on) => { stars.visible = moon.visible = on; }, update: () => undefined };
}

/** With a glow, the last step grades the whole picture. Then the sky is graded in the lighter mode too, or it would change colour in between. */
export const domeFor = (look: Look, from: T.Vector3): Dome => (look.sky === 'day' ? simulated(from) : painted(look.sky, look.stars ? from : null, look.land === 'story' && !look.stars ? { at: from, color: look.sun.color } : null, look.bloom > 0));

/** Round clouds that drift over the town. */
export function cloudsOf(color: string): T.Mesh {
  const roll = dice(23);
  const puffs: Piece[] = [];
  for (let i = 0; i < 15; i++) {
    const a = roll() * Math.PI * 2;
    const far = 130 + roll() * 130;
    const [x, y, z] = [Math.cos(a) * far, 58 + roll() * 34, Math.sin(a) * far];
    for (let k = 0; k < 5; k++) puffs.push([new T.SphereGeometry(5 + roll() * 5, 16, 12).scale(1.3, 0.72, 1).translate(x + (k - 2) * 7, y + (roll() - 0.3) * 3, z + (roll() - 0.5) * 8), color]);
  }
  return new T.Mesh(lump(...puffs), new T.MeshLambertMaterial({ color: '#ffffff', emissive: '#b9d8f2', emissiveIntensity: 0.45, fog: false }));
}
