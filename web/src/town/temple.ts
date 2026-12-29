import * as T from 'three';
import type { Garden } from './land.ts';
import { type Parts } from './parts.ts';
import { darker, hip, paperLamp } from './story.ts';

/** The temple on the hill. Every stone, beam and roof is made here from a few numbers. */

const TIERS = [{ half: 4, high: 3.3, eave: 2.3, rise: 1.25 }, { half: 3, high: 2.5, eave: 2.1, rise: 1.15 }, { half: 2.1, high: 2.1, eave: 2, rise: 2.7 }] as const;
const BASE = 0.95;

/** A wall of blocks that nobody cut quite the same. */
function blocks(parts: Parts, half: number, y: number, rows: number, tall: number, roll: () => number): void {
  for (let r = 0; r < rows; r++) for (let side = 0; side < 4; side++) {
    for (let at = -half + (r % 2) * 0.35; at < half - 0.1;) {
      const w = Math.min(half - at, 0.7 + roll() * 0.75);
      const [along, out] = [at + w / 2, half - 0.24 + roll() * 0.07];
      const [x, z] = side === 0 ? [along, out] : side === 1 ? [along, -out] : side === 2 ? [out, along] : [-out, along];
      parts.box('oldStone', (side < 2 ? w : 0.5) - 0.035, tall - 0.03, (side < 2 ? 0.5 : w) - 0.035, x, y + r * tall, z, (roll() - 0.5) * 0.02);
      at += w;
    }
  }
}

export function temple(g: Garden, roll: () => number, make: () => Parts): T.Group {
  const parts = make();
  darker(parts, 0, 0, 0, g.temple.half * 1.75);
  blocks(parts, g.temple.half, -0.35, 3, (BASE + 0.35) / 3, roll);
  parts.box('oldStone', g.temple.half * 2 - 0.5, 0.16, g.temple.half * 2 - 0.5, 0, BASE - 0.14, 0);
  for (let i = 0; i < 4; i++) parts.box('oldStone', 3.2 - i * 0.02, BASE - i * 0.24, 0.34, 0, 0, g.temple.half + 0.16 + i * 0.32);
  let y = BASE;
  TIERS.forEach((t, i) => {
    const next = TIERS[i + 1]?.half ?? 0;
    parts.box('plaster', t.half * 2 - 0.1, t.high, t.half * 2 - 0.1, 0, y, 0);
    const posts = [-1, -0.36, 0.36, 1].map((k) => k * (t.half - 0.02));
    for (const p of posts) for (const s of [-1, 1]) parts.tube('clothCoral', 0.15, t.high, p, y, s * t.half, 0.14, 10).tube('clothCoral', 0.15, t.high, s * t.half, y, p, 0.14, 10);
    for (const h of [0.02, t.high * 0.62, t.high - 0.5]) for (const s of [-1, 1]) parts.box('bark', t.half * 2 + 0.2, 0.14, 0.12, 0, y + h, s * (t.half + 0.03)).box('bark', 0.12, 0.14, t.half * 2 + 0.2, s * (t.half + 0.03), y + h, 0);
    // Light behind paper, and the brackets that carry the roof.
    const w = t.half * 0.6;
    for (const s of [-1, 1]) {
      for (const k of i === 0 ? [-0.68, 0.68] : [0]) parts.box('lamp', w * 0.62, t.high * 0.42, 0.04, k * t.half, y + t.high * 0.16, s * (t.half - 0.02)).box('bark', 0.05, t.high * 0.42, 0.07, k * t.half, y + t.high * 0.16, s * (t.half - 0.01));
      for (let k = -4; k <= 4; k++) {
        const at = (k / 4) * t.half;
        parts.box('bark', 0.13, 0.15, 0.95, at, y + t.high - 0.3, s * (t.half + 0.4)).box('bark', 0.95, 0.15, 0.13, s * (t.half + 0.4), y + t.high - 0.3, at);
        parts.box('clothCoral', 0.3, 0.13, 0.3, at, y + t.high - 0.45, s * (t.half + 0.2)).box('clothCoral', 0.3, 0.13, 0.3, s * (t.half + 0.2), y + t.high - 0.45, at);
      }
    }
    if (i === 0) for (const s of [-1, 1]) parts.box('bark', 0.86, 2.1, 0.08, s * 0.45, y, t.half + 0.02).add('gold', new T.SphereGeometry(0.06, 12, 8), s * 0.1, y + 1.05, t.half + 0.09);
    const half = t.half + t.eave;
    const top = y + t.high - 0.18;
    hip(parts, { w: half, d: half }, { w: next, d: next }, t.rise, top, 'copper');
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const [x, z, at] = [a * (half - 0.12), b * (half - 0.12), top + 0.4];
      parts.tube('gold', 0.02, 0.3, x, at - 0.32, z, 0.02, 6).add('gold', new T.CylinderGeometry(0.07, 0.15, 0.28, 12), x, at - 0.44, z);
      const from = new T.Vector3(a * half, top + 0.55, b * half);
      const to = new T.Vector3(a * Math.max(next, 0.1), top + t.rise, b * Math.max(next, 0.1));
      ridge(parts, from, to);
    }
    y += t.high + (i < 2 ? t.rise - 0.32 : t.rise - 0.25);
  });
  for (const x of [-1.5, 1.5]) paperLamp(parts, x, BASE + 2.35, TIERS[0].half + 0.75, 0.26);
  spire(parts, y);
  const group = parts.bake();
  group.position.set(0, g.top.high - 0.02, g.top.z);
  return group;
}

/** The raised edge where two sides of a roof meet. It hangs through like the roof does. */
function ridge(parts: Parts, from: T.Vector3, to: T.Vector3): void {
  const middle = from.clone().lerp(to, 0.5);
  middle.y -= 0.55 * (to.y - from.y) * 0.45 + 0.1;
  parts.add('copper', new T.TubeGeometry(new T.QuadraticBezierCurve3(from, middle, to), 10, 0.09, 6));
}

/** Nine golden rings, as on the old ones. */
function spire(parts: Parts, y: number): void {
  parts.box('copper', 0.85, 0.3, 0.85, 0, y - 0.15, 0).add('gold', new T.SphereGeometry(0.42, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0, y + 0.14, 0);
  parts.tube('gold', 0.07, 4.1, 0, y + 0.3, 0, 0.04, 10);
  for (let i = 0; i < 9; i++) parts.add('gold', new T.TorusGeometry(0.36 - i * 0.022, 0.045, 8, 26).rotateX(Math.PI / 2), 0, y + 0.95 + i * 0.27, 0);
  parts.add('gold', new T.SphereGeometry(0.17, 18, 12), 0, y + 3.75, 0).add('gold', new T.ConeGeometry(0.1, 0.42, 12), 0, y + 4.25, 0);
}
