import * as T from 'three';
import type { Parts } from './parts.ts';
import { look } from './looks.ts';

/** The wind everyone shares, in seconds. */
export const wind = { value: 0 };
const PINKS = ['#f9b4c0', '#ffd0d8', '#ffe3e6', '#f59fb1'] as const;
const PER_CROWN = 104;
/** How wide one little bunch of flowers is, in metres. */
const BUNCH = 0.4;

/** Every blossom of the town in one draw. Each one has its own place, size, turn and colour, so no two trees are alike. */
export class Blossoms {
  readonly #at: { x: number; y: number; z: number; size: number; out: T.Vector3; tint: number; roll: number }[] = [];

  /** A cloud of blossom around the end of a branch. */
  crown(x: number, y: number, z: number, r: number, roll: () => number): void {
    for (let i = 0; i < PER_CROWN * Math.min(1.6, r * r); i++) {
      const up = roll() * 2 - 1;
      const a = roll() * Math.PI * 2;
      const flat = Math.sqrt(1 - up * up);
      const out = new T.Vector3(Math.cos(a) * flat, up, Math.sin(a) * flat);
      const far = r * (0.5 + roll() * 0.6);
      this.#at.push({ x: x + out.x * far, y: y + out.y * far * 0.74, z: z + out.z * far, size: 0.75 + roll() * 0.75, out, tint: roll(), roll: roll() });
    }
  }

  /** Mixed, so drawing only the first half thins every tree a little instead of dropping some. */
  bake(roll: () => number): T.InstancedMesh | null {
    if (!this.#at.length) return null;
    const all = this.#at.map((b) => ({ b, k: roll() })).toSorted((p, q) => p.k - q.k).map(({ b }) => b);
    const shape = petals();
    shape.setAttribute('outward', new T.InstancedBufferAttribute(new Float32Array(all.flatMap(({ out }) => [out.x, out.y * 0.8 + 0.35, out.z])), 3));
    const paint = new T.MeshLambertMaterial({ side: T.DoubleSide, map: bunch(), alphaTest: 0.4, alphaToCoverage: true, emissive: '#ffb7c4', emissiveIntensity: look().night ? 0.05 : 0.16 });
    paint.onBeforeCompile = (shader) => {
      shader.uniforms.wind = wind;
      shader.vertexShader = `uniform float wind;\nattribute vec3 outward;\n${shader.vertexShader}`
        // Lit as one round cloud, not as thousands of flat leaves.
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalize(normalMatrix * outward);')
        .replace('#include <project_vertex>', `vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
          float gust = sin(wind * 1.1 + instanceMatrix[3].x * 0.16 + instanceMatrix[3].z * 0.1);
          mvPosition.x += gust * 0.05 + 0.02 * sin(wind * 3.1 + instanceMatrix[3].y * 9.0 + instanceMatrix[3].x * 5.0);
          mvPosition = modelViewMatrix * mvPosition; gl_Position = projectionMatrix * mvPosition;`);
      // The light must not flip on the back of a petal.
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    const mesh = new T.InstancedMesh(shape, paint, all.length);
    const put = new T.Object3D();
    const colors = PINKS.map((c) => new T.Color(c));
    all.forEach((b, i) => {
      put.position.set(b.x, b.y, b.z);
      put.rotation.set(b.roll * 6.3, b.tint * 40, b.roll * 91);
      put.scale.setScalar(b.size);
      put.updateMatrix();
      mesh.setMatrixAt(i, put.matrix);
      mesh.setColorAt(i, colors[Math.floor(b.tint * colors.length)]!);
    });
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.userData = { own: true, all: all.length };
    this.#at.length = 0;
    return mesh;
  }
}

/** A small card, a little bent. */
function petals(): T.BufferGeometry {
  const g = new T.PlaneGeometry(BUNCH, BUNCH, 1, 2);
  const at = g.attributes.position!;
  for (let i = 0; i < at.count; i++) at.setZ(i, Math.abs(at.getY(i)) * -0.35);
  return g;
}

let painted: T.CanvasTexture | null = null;
/** Seven five-petalled flowers, painted once and kept. */
function bunch(): T.CanvasTexture {
  if (painted) return painted;
  const el = document.createElement('canvas');
  el.width = el.height = 256;
  const c = el.getContext('2d')!;
  const flower = (x: number, y: number, r: number, turn: number, shade: string): void => {
    for (let k = 0; k < 5; k++) {
      c.save();
      c.translate(x, y);
      c.rotate(turn + (k / 5) * Math.PI * 2);
      c.fillStyle = shade;
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(r * 0.62, -r * 0.3, r * 0.5, -r * 1.05, r * 0.1, -r);
      c.lineTo(0, -r * 0.86);
      c.lineTo(-r * 0.1, -r);
      c.bezierCurveTo(-r * 0.5, -r * 1.05, -r * 0.62, -r * 0.3, 0, 0);
      c.fill();
      c.restore();
    }
    c.fillStyle = '#e58a9d';
    c.beginPath(); c.arc(x, y, r * 0.17, 0, 7); c.fill();
  };
  // Transparent pixels are pink too, or a dark rim would show around every flower from far away.
  c.fillStyle = 'rgba(255, 226, 231, 0.01)'; c.fillRect(0, 0, 256, 256);
  for (const [x, y, r, turn, shade] of [[62, 70, 52, 0.2, '#f3dfe3'], [178, 58, 50, 1.1, '#fff4f5'], [128, 132, 58, 0.6, '#ffffff'], [50, 184, 46, 0.9, '#fbeaed'], [196, 158, 52, 0.1, '#f1dadf'], [128, 212, 42, 0.5, '#fff6f7'], [232, 224, 24, 0.8, '#f6e3e7']] as const) flower(x, y, r, turn, shade);
  painted = new T.CanvasTexture(el);
  painted.colorSpace = T.SRGBColorSpace;
  painted.anisotropy = 4;
  return painted;
}

const UP = new T.Vector3(0, 1, 0);
/** One bent branch from here to there. */
function limb(parts: Parts, from: T.Vector3, to: T.Vector3, r0: number, r1: number): void {
  const along = to.clone().sub(from);
  const g = new T.CylinderGeometry(r1, r0, along.length() * 1.04, 7).translate(0, along.length() / 2, 0).applyQuaternion(new T.Quaternion().setFromUnitVectors(UP, along.clone().normalize()));
  parts.add('bark', g, from.x, from.y, from.z);
}

/** Grows a cherry tree: a leaning trunk, branches that split, and blossom around every end. */
export function cherry(parts: Parts, blossoms: Blossoms, x: number, y: number, z: number, roll: () => number, size = 1): void {
  const at = new T.Vector3(x, y - 0.1, z);
  const lean = new T.Vector3((roll() - 0.5) * 0.9, 0, (roll() - 0.5) * 0.6);
  const knee = at.clone().add(new T.Vector3(lean.x * 0.35, 0.95 + roll() * 0.35, lean.z * 0.35).multiplyScalar(size));
  const fork = knee.clone().add(new T.Vector3(-lean.x * 0.5, 0.75 + roll() * 0.5, -lean.z * 0.3).multiplyScalar(size));
  limb(parts, at, knee, 0.21 * size, 0.15 * size);
  limb(parts, knee, fork, 0.15 * size, 0.12 * size);
  const count = 4 + Math.floor(roll() * 2);
  const turn = roll() * 6;
  const cloud = (p: T.Vector3, r: number): void => {
    parts.add(roll() < 0.6 ? 'blossom' : 'blossomPale', new T.IcosahedronGeometry(r * 0.46, 1).scale(1, 0.72, 1), p.x, p.y, p.z);
    blossoms.crown(p.x, p.y, p.z, r, roll);
  };
  for (let i = 0; i < count; i++) {
    const a = turn + (i / count) * Math.PI * 2 + (roll() - 0.5) * 0.7;
    const out = (0.85 + roll() * 0.6) * size;
    const elbow = fork.clone().add(new T.Vector3(Math.cos(a) * out, (0.45 + roll() * 0.55) * size, Math.sin(a) * out));
    limb(parts, fork, elbow, 0.09 * size, 0.05 * size);
    const end = elbow.clone().add(new T.Vector3(Math.cos(a + 0.4) * 0.6, 0.35 + roll() * 0.4, Math.sin(a + 0.4) * 0.6).multiplyScalar(size));
    limb(parts, elbow, end, 0.05 * size, 0.025 * size);
    cloud(end, (0.72 + roll() * 0.34) * size);
    if (roll() < 0.6) cloud(elbow.clone().add(new T.Vector3((roll() - 0.5) * 0.7, 0.5, (roll() - 0.5) * 0.7)), (0.55 + roll() * 0.25) * size);
  }
  cloud(fork.clone().add(new T.Vector3(0, 1.35 * size, 0)), (0.85 + roll() * 0.3) * size);
}
