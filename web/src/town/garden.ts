import * as T from 'three';
import { Blossoms, cherry, wind } from './blossoms.ts';
import { Drift } from './drift.ts';
import { Film } from './film.ts';
import { archAt, climbAt, type Garden as Land, GROUND, hillAt, noise, rough, shoreAt } from './land.ts';
import { look } from './looks.ts';
import { Mist } from './mist.ts';
import { discard, Parts } from './parts.ts';
import type { Box } from './plan.ts';
import { dice } from './random.ts';
import { darker, pine, stone } from './story.ts';
import { temple } from './temple.ts';
import { MIRRORED, Water } from './water.ts';

const CELL = 1.5;
const PLANK = 0.31;
const TREAD = 0.5;
const CHERRIES = 22;
const PINES = 20;
const LANE = 3.4;

/** What the sky does to the garden. */
export interface Air { sky: T.Color; low: T.Color; haze: T.Color; sun: T.Vector3; light: T.Color; power: number; isNight: boolean }

/** The pond, the hill and the temple behind the calm town. */
export class Garden {
  readonly group = new T.Group();
  readonly posts: Box[] = [];
  readonly water: Water;
  readonly #drift: Drift;
  readonly #mist: Mist;
  readonly #built: T.Group[];
  readonly #petals: T.InstancedMesh | null;

  constructor(readonly land: Land) {
    const roll = dice(907);
    const [parts, blossoms] = [new Parts(), new Blossoms()];
    bridge(parts, land);
    steps(parts, land, roll);
    shore(parts, land, roll);
    this.#plant(parts, blossoms, roll);
    this.posts.push(...parts.posts);
    this.#petals = blossoms.bake(roll);
    this.#built = [hill(land), parts.bake(), temple(land, roll, () => new Parts())];
    this.water = new Water(land);
    this.#drift = new Drift(land, roll);
    this.#mist = new Mist(land);
    this.group.add(...this.#built, this.water.mesh, this.#drift.mesh, this.#mist.group, ...(this.#petals ? [this.#petals] : []));
    for (const o of [...this.#built, ...(this.#petals ? [this.#petals] : [])]) o.traverse((m) => m.layers.enable(MIRRORED));
  }

  /** Trees stand around the water and up the hill, never on the path and never in the way of the film. */
  #plant(parts: Parts, blossoms: Blossoms, roll: () => number): void {
    const { land } = this;
    const taken: { x: number; z: number }[] = [];
    const isFree = (x: number, z: number, room: number): boolean => Math.abs(x) > 4.6 && shoreAt(land, { x, z }) > 1.12 && Math.hypot(x, z - land.top.z) > land.temple.half + 5
      && Film.clear(land.edge, x, z) > LANE && !Film.hides(land.edge, x, z) && taken.every((t) => Math.hypot(t.x - x, t.z - z) > room);
    const grow = (count: number, isCherry: boolean, from: () => { x: number; z: number }): void => {
      for (let i = 0, tries = 0; i < count && tries < count * 40; tries++) {
        const { x, z } = from();
        if (!isFree(x, z, isCherry ? 4.2 : 3.4)) continue;
        const y = Math.max(0, hillAt(land, { x, z }));
        const size = isCherry ? 1.15 + roll() * 0.55 : 1 + roll() * 0.9;
        taken.push({ x, z });
        parts.post(x, z, 0.4 * size);
        if (y < 0.6) darker(parts, x, y, z, 1.7 * size);
        if (isCherry) cherry(parts, blossoms, x, y, z, roll, size); else pine(parts, x, y, z, roll, size);
        i += 1;
      }
    };
    // Along the steps and around the shore first, where you see them best.
    grow(8, true, () => ({ x: (roll() < 0.5 ? -1 : 1) * (4.8 + roll() * 5), z: land.steps.from - roll() * 26 }));
    grow(CHERRIES - 8, true, () => { const a = roll() * Math.PI * 2; const r = 1.2 + roll() * 0.35; return { x: Math.cos(a) * land.pond.rx * r, z: land.pond.z + Math.sin(a) * land.pond.rz * r * 1.15 }; });
    grow(PINES, false, () => ({ x: (roll() * 2 - 1) * 58, z: land.steps.from - 2 - roll() * 62 }));
  }

  paint(air: Air): void {
    this.water.paint(air.sky, air.low, air.sun, air.light, air.power);
    this.#drift.paint(air.isNight ? new T.Color(air.haze).lerp(new T.Color('#ffffff'), 0.35) : new T.Color('#ffffff'));
    this.#mist.paint(air.haze, air.sun, air.light, air.power);
  }

  update(isRich: boolean): void {
    const t = wind.value;
    this.water.update(t, this.#drift.drops);
    this.#drift.update(t);
    this.#mist.update(t);
    for (const m of [this.#drift.mesh, this.#petals]) if (m) m.count = Math.round((m.userData.all as number) * (isRich ? 1 : 0.55));
  }

  dispose(): void {
    this.group.removeFromParent();
    this.#built.forEach(discard);
    if (this.#petals) { this.#petals.geometry.dispose(); (this.#petals.material as T.Material).dispose(); this.#petals.dispose(); }
    this.water.dispose();
    this.#drift.dispose();
    this.#mist.dispose();
  }
}

/** The ground itself: a flat sheet that noise pushes up into a hill. */
function hill(g: Land): T.Group {
  const [across, deep] = [Math.round((GROUND.x * 2) / CELL), Math.round((GROUND.back - GROUND.front) / CELL)];
  const shape = new T.PlaneGeometry(GROUND.x * 2, GROUND.back - GROUND.front, across, deep).rotateX(-Math.PI / 2).translate(0, 0, g.edge - (GROUND.back + GROUND.front) / 2);
  const at = shape.attributes.position as T.BufferAttribute;
  const palette = look().palette!;
  const [grass, moss, dry, sand] = [palette.grass!, '#8fa474', '#d5c48f', palette.asphalt!].map((c) => new T.Color(c)) as [T.Color, T.Color, T.Color, T.Color];
  const paint = new Float32Array(at.count * 3);
  const c = new T.Color();
  for (let i = 0; i < at.count; i++) {
    const p = { x: at.getX(i), z: at.getZ(i) };
    const y = hillAt(g, p);
    at.setY(i, y);
    const slope = Math.hypot(hillAt(g, { x: p.x + 0.8, z: p.z }) - y, hillAt(g, { x: p.x, z: p.z + 0.8 }) - y) / 0.8;
    const isEdge = T.MathUtils.smoothstep(y, -0.1, 0.02);
    c.copy(grass).lerp(moss, isEdge * T.MathUtils.clamp(slope * 1.1 + y * 0.03 + rough(p.x * 0.13, p.z * 0.13) * 0.4, 0, 0.9)).lerp(dry, isEdge * 0.55 * T.MathUtils.smoothstep(noise(p.x * 0.17 + 40, p.z * 0.17), 0.55, 0.85));
    const isPath = p.z > g.top.z + g.temple.half ? 1 - T.MathUtils.smoothstep(Math.abs(p.x), 1.6, 3.2) : 0;
    const isShore = 1 - T.MathUtils.smoothstep(shoreAt(g, p), 1.04, 1.16);
    const isCourt = 1 - T.MathUtils.smoothstep(Math.hypot(p.x, p.z - g.top.z), 9.5, 12);
    c.lerp(sand, Math.max(isPath, isShore, isCourt) * 0.92);
    paint.set([c.r, c.g, c.b], i * 3);
  }
  shape.setAttribute('color', new T.BufferAttribute(paint, 3));
  shape.deleteAttribute('uv');
  shape.computeVertexNormals();
  const mesh = new T.Mesh(shape, meadow());
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.own = true;
  return new T.Group().add(mesh);
}

/** Grass that is never one flat colour: broad soft patches, and fine blades up close. */
function meadow(): T.MeshStandardMaterial {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 spot;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nspot = position;');
    shader.fragmentShader = `varying vec3 spot;
      float dot2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 9301.7); }
      float soft(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(dot2(i), dot2(i + vec2(1.0, 0.0)), f.x), mix(dot2(i + vec2(0.0, 1.0)), dot2(i + vec2(1.0, 1.0)), f.x), f.y); }
      ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
      float near = 1.0 - smoothstep(6.0, 34.0, length(vViewPosition));
      float patches = soft(spot.xz * 0.55) * 0.6 + soft(spot.xz * 1.9) * 0.4;
      float blades = soft(vec2(spot.x * 9.0 + spot.z * 2.0, spot.z * 4.0 - spot.x)) - 0.5;
      // None of it where the hill runs out, so nobody sees where the field begins.
      float inside = smoothstep(-0.055, -0.005, spot.y);
      diffuseColor.rgb *= 1.0 + inside * (0.2 * patches - 0.1 + 0.2 * blades * near);`);
  };
  return material;
}

/** Red, high and round, plank by plank. */
function bridge(parts: Parts, g: Land): void {
  const { from, to, half } = g.bridge;
  const tilt = (z: number): number => Math.atan2(archAt(g, z - 0.1) - archAt(g, z + 0.1), 0.2);
  const count = Math.round((from - to) / PLANK);
  const beam = (x: number, up: number, w: number, h: number, name: 'bark' | 'clothCoral', long: number): void => {
    const pieces = Math.round((from - to) / long);
    for (let i = 0; i < pieces; i++) {
      const z = from - (i + 0.5) * ((from - to) / pieces);
      const step = (from - to) / pieces / Math.cos(tilt(z));
      parts.add(name, new T.BoxGeometry(w, h, step + 0.03).rotateX(tilt(z)), x, archAt(g, z) + up, z);
    }
  };
  for (let i = 0; i < count; i++) {
    const z = from - (i + 0.5) * PLANK;
    parts.add('deskWood', new T.BoxGeometry(half * 2 + 0.3, 0.07, PLANK - 0.025).rotateX(tilt(z)), 0, archAt(g, z) - 0.035, z);
  }
  for (const s of [-1, 1]) {
    const x = s * (half + 0.1);
    beam(x, -0.2, 0.2, 0.3, 'clothCoral', 1.2);
    beam(x, 0.52, 0.07, 0.08, 'clothCoral', 1.2);
    beam(x, 0.98, 0.13, 0.1, 'clothCoral', 1.2);
    const posts = 12;
    for (let i = 0; i <= posts; i++) {
      const z = from - (i / posts) * (from - to);
      const y = archAt(g, z);
      parts.tube('clothCoral', 0.09, 1.22, x, y - 0.1, z, 0.09, 10).add('gold', new T.SphereGeometry(0.115, 12, 9).scale(1, 1.25, 1), x, y + 1.2, z);
      if (i % 3 === 0 && shoreAt(g, { x: 0, z }) < 1) parts.tube('bark', 0.13, y + 0.75, s * (half - 0.2), -0.8, z, 0.12, 8);
    }
  }
}

/** Every step is four stones, and none of them lies quite straight. */
function steps(parts: Parts, g: Land, roll: () => number): void {
  const { from, to, half } = g.steps;
  const rise = (g.top.high / (from - to)) * TREAD;
  for (let i = 0, z = from; z > to + 0.01; i++, z -= TREAD) {
    let x = -half;
    while (x < half - 0.05) {
      const w = half - x < 1.5 ? half - x : 0.75 + roll() * 0.6;
      parts.box('oldStone', w - 0.03, rise + 0.34, TREAD + 0.09, x + w / 2, climbAt(g, z) - 0.34 + (roll() - 0.5) * 0.02, z - TREAD / 2 + (roll() - 0.5) * 0.04, (roll() - 0.5) * 0.03);
      x += w;
    }
    if (i % 2 === 0) for (const s of [-1, 1]) stone(parts, s * (half + 0.28 + roll() * 0.2), z, 0.26 + roll() * 0.18, climbAt(g, z) - 0.12);
  }
  for (const z of [from + 0.9, from - 8.4, from - 16.8, to - 1.1]) for (const s of [-1, 1]) lantern(parts, s * (half + 1.05), Math.max(climbAt(g, z) - 0.15, hillAt(g, { x: s * (half + 1.05), z })), z);
  for (const s of [-1, 1]) lantern(parts, s * (g.bridge.half + 1.3), 0, g.bridge.from + 1.2);
  // Flat stones from the gate to the bridge, and from the bridge to the hill.
  for (const [a, b] of [[g.edge - 8, g.bridge.from], [g.bridge.to, from]] as const) for (let z = a; z > b; z -= 0.95) {
    parts.add('oldStone', new T.CylinderGeometry(0.5 + roll() * 0.18, 0.62 + roll() * 0.1, 0.1, 9), (roll() - 0.5) * 1.1, 0.05, z, roll() * 3);
  }
  for (let i = 0; i < 26; i++) {
    const [x, z] = [(roll() * 2 - 1) * 1.5, to - 0.6 - roll() * (to - g.top.z - g.temple.half - 1.6)];
    parts.add('oldStone', new T.CylinderGeometry(0.5 + roll() * 0.25, 0.7, 0.08, 9), x, g.top.high + 0.02, z, roll() * 3);
  }
}

/** A stone lantern with a copper hat and a golden knob. */
function lantern(parts: Parts, x: number, y: number, z: number): void {
  parts.post(x, z, 0.6);
  darker(parts, x, y, z, 0.8);
  parts.tube('oldStone', 0.36, 0.24, x, y - 0.06, z, 0.31, 6).tube('oldStone', 0.15, 0.85, x, y + 0.16, z, 0.13, 8).tube('oldStone', 0.2, 0.16, x, y + 1, z, 0.33, 6);
  parts.box('lamp', 0.27, 0.3, 0.27, x, y + 1.16, z);
  for (const a of [-1, 1]) for (const b of [-1, 1]) parts.box('oldStone', 0.07, 0.31, 0.07, x + a * 0.15, y + 1.16, z + b * 0.15);
  parts.add('copper', new T.CylinderGeometry(0.08, 0.5, 0.3, 6), x, y + 1.61, z).add('gold', new T.SphereGeometry(0.08, 12, 8), x, y + 1.82, z);
}

/** Stones along the water, and leaves that float on it. */
function shore(parts: Parts, g: Land, roll: () => number): void {
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2 + roll() * 0.04;
    const p = { x: Math.cos(a) * g.pond.rx, z: g.pond.z + Math.sin(a) * g.pond.rz };
    const out = (1.01 + roll() * 0.05) / shoreAt(g, p);
    const [x, z] = [p.x * out, g.pond.z + (p.z - g.pond.z) * out];
    if (Math.abs(x) < g.bridge.half + 0.5) continue;
    stone(parts, x, z, 0.28 + roll() ** 3 * 0.95, -0.12);
  }
  for (const [x, z, r] of [[-15.5, 2.4, 1.15], [-14.2, 3.2, 0.6], [17, -3, 1.3], [18.6, -2, 0.7], [9, 5.4, 0.7]] as const) stone(parts, x, g.pond.z + z, r, -0.25);
  for (let i = 0; i < 34; i++) {
    const [x, z] = [(roll() < 0.5 ? -1 : 1) * (6 + roll() * 17), g.pond.z + (roll() * 2 - 1) * 9];
    if (shoreAt(g, { x, z }) > 0.88 || Film.clear(g.edge, x, z) < 1.4) continue;
    parts.add(i % 3 ? 'leaves' : 'leavesDark', new T.CylinderGeometry(0.3 + roll() * 0.25, 0.3, 0.015, 16, 1, false, 0.25, 5.9), x, 0.005, z, roll() * 6);
    if (i % 5 === 0) for (let k = 0; k < 7; k++) parts.add('blossomPale', new T.SphereGeometry(0.1, 8, 6).scale(0.5, 1.2, 0.35).translate(0, 0.08, 0.08).rotateX(0.5), x, 0.02, z, (k / 7) * Math.PI * 2);
  }
}
