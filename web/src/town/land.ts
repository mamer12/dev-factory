import { KERB, ROAD } from './plan.ts';
import type { Box, Point, TownPlan } from './plan.ts';

/** The garden behind the calm town: a pond with a bridge, and a hill with a temple. Pure numbers, in metres. No Three.js here. */

export interface Garden {
  /** Where the town ends and the garden begins. Everything here lies on the -z side of it. */
  edge: number;
  /** How far you can walk. */
  z0: number;
  pond: { z: number; rx: number; rz: number };
  bridge: { from: number; to: number; half: number; high: number };
  steps: { from: number; to: number; half: number };
  /** The flat top of the hill, with the temple in its middle. */
  top: { z: number; r: number; high: number };
  temple: { half: number };
}
/** Size of the piece of ground that has hills. */
export const GROUND = { x: 84, back: 142, front: 7 } as const;
export const WATER = -0.02;
const PATH = 2.6;
const FIELD = 0.03;

export const gardenOf = (edge: number): Garden => ({
  edge, z0: edge - 108,
  pond: { z: edge - 30, rx: 31, rz: 12 },
  bridge: { from: edge - 15.5, to: edge - 44.5, half: 1.7, high: 1.9 },
  steps: { from: edge - 47, to: edge - 72, half: 2.2 },
  top: { z: edge - 86, r: 15, high: 11 },
  temple: { half: 6.2 },
});

const clamp01 = (t: number): number => Math.max(0, Math.min(1, t));
const smooth = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

const corner = (x: number, z: number): number => {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
/** Soft random hills from 0 to 1, one every metre. */
export function noise(x: number, z: number): number {
  const [i, k] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [smooth(0, 1, x - i), smooth(0, 1, z - k)];
  return mix(mix(corner(i, k), corner(i + 1, k), u), mix(corner(i, k + 1), corner(i + 1, k + 1), u), v);
}
/** Large hills with smaller ones on them, from -1 to 1. */
export const rough = (x: number, z: number): number => (noise(x, z) + noise(x * 2.1 + 9, z * 2.1) * 0.5 + noise(x * 4.3, z * 4.3 + 5) * 0.25) / 0.875 - 1;

/** Below 1 is water. The shore is not a perfect oval. */
export function shoreAt({ pond }: Garden, { x, z }: Point): number {
  const [u, v] = [x / pond.rx, (z - pond.z) / pond.rz];
  const a = Math.atan2(v, u);
  return Math.hypot(u, v) / (1 + 0.07 * Math.sin(a * 3 + 0.6) + 0.05 * Math.sin(a * 5 + 2));
}

/** How high the steps are here. */
export const climbAt = (g: Garden, z: number): number => g.top.high * clamp01((g.steps.from - z) / (g.steps.from - g.steps.to));
const isBridge = ({ bridge }: Garden, { x, z }: Point): boolean => Math.abs(x) <= bridge.half + 0.3 && z <= bridge.from && z >= bridge.to;
export const archAt = ({ bridge }: Garden, z: number): number => {
  const t = (2 * z - bridge.from - bridge.to) / (bridge.from - bridge.to);
  return 0.1 + (bridge.high * (1 + Math.cos(Math.PI * Math.min(1, Math.abs(t))))) / 2;
};

/** The bare ground, without the bridge and the steps on it. */
export function hillAt(g: Garden, p: Point): number {
  const { x, z } = p;
  const far = Math.hypot(x * 0.62, z - g.top.z);
  const foot = 41 + 6 * rough(x * 0.05 + 3, z * 0.05);
  const slope = smooth(foot, g.top.r, far);
  const isRough = smooth(g.top.r, g.top.r + 9, far) * smooth(1.05, 1.7, shoreAt(g, p));
  const rolling = (rough(x * 0.09, z * 0.09 + 20) + 0.55) * (0.9 + slope * 1.9) * isRough;
  const wild = FIELD + g.top.high * slope + Math.max(0, rolling);
  const onPath = 1 - smooth(PATH, PATH + 3.4, Math.abs(x));
  const trodden = z > g.top.z ? mix(wild, z < g.steps.from ? climbAt(g, z) - 0.28 * clamp01((g.steps.from - z) / 2) * clamp01((z - g.steps.to) / 2) : FIELD, onPath) : wild;
  const wet = mix(-0.8, mix(trodden, 0.16, 1 - smooth(1.08, 1.3, shoreAt(g, p))), smooth(0.9, 1.04, shoreAt(g, p)));
  // It runs out into the flat fields around it, just below them.
  const out = Math.min(smooth(GROUND.x, GROUND.x - 16, Math.abs(x)), smooth(g.edge - GROUND.back, g.edge - GROUND.back + 16, z), smooth(g.edge - GROUND.front, g.edge - GROUND.front - 5, z));
  return mix(-0.12, wet, out);
}

/** Where your feet are, anywhere under the open sky. */
export function groundAt(plan: Pick<TownPlan, 'streets' | 'garden'>, p: Point): number {
  const g = plan.garden;
  if (!g || p.z >= g.edge) return Math.abs(p.x) < ROAD / 2 || plan.streets.some((s) => Math.abs(p.z - s.z) < ROAD / 2) ? 0 : KERB;
  if (isBridge(g, p)) return archAt(g, p.z);
  if (Math.abs(p.x) <= g.steps.half && p.z <= g.steps.from && p.z >= g.steps.to) return climbAt(g, p.z);
  return Math.max(0, hillAt(g, p));
}

/** Nobody walks on water or through a railing. */
export function gardenSolids(g: Garden): Box[] {
  const { bridge, pond, temple, top } = g;
  const rail = (s: number): Box => ({ x0: Math.min(s * bridge.half, s * (bridge.half + 0.2)), x1: Math.max(s * bridge.half, s * (bridge.half + 0.2)), z0: bridge.to, z1: bridge.from });
  const boxes: Box[] = [rail(-1), rail(1), { x0: -temple.half, x1: temple.half, z0: top.z - temple.half, z1: top.z + temple.half + 1.3 }];
  for (let z = pond.z - pond.rz * 1.2; z < pond.z + pond.rz * 1.2; z += 1) for (const s of [-1, 1]) {
    let x = 0;
    for (let at = 0; at < pond.rx * 1.2; at += 0.5) if (shoreAt(g, { x: s * at, z: z + 0.5 }) < 1) x = at;
    if (x > bridge.half) boxes.push({ x0: s > 0 ? bridge.half : -x, x1: s > 0 ? x : -bridge.half, z0: z, z1: z + 1 });
  }
  return boxes;
}
/** The furthest you can walk to that side. */
export const northOf = (plan: Pick<TownPlan, 'z0' | 'garden'>): number => plan.garden?.z0 ?? plan.z0;
