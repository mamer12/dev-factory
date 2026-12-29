import { Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3, type WebGLRenderer } from 'three';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { Blossoms, cherry } from '../web/src/town/blossoms.ts';
import { Film, FILM_SECONDS } from '../web/src/town/film.ts';
import { Garden } from '../web/src/town/garden.ts';
import { archAt, gardenOf, gardenSolids, groundAt, hillAt, shoreAt } from '../web/src/town/land.ts';
import { wear } from '../web/src/town/looks.ts';
import { Parts } from '../web/src/town/parts.ts';
import { planTown, type Point, streetOf, type TownPlan } from '../web/src/town/plan.ts';
import { dice } from '../web/src/town/random.ts';
import { step, type Place } from '../web/src/town/walk.ts';
import { wayTo } from '../web/src/town/path.ts';
import { paperDocument } from './paper.ts';

const town = planTown(streetOf([{ id: 'shop', name: 'Shop', desks: 2, rest: 1 }]));
const land = gardenOf(town.z0);
let garden: Garden;
let plan: TownPlan;
beforeAll(() => {
  vi.stubGlobal('document', paperDocument());
  wear('story', 'day');
  garden = new Garden(land);
  plan = { ...town, garden: land, stands: [...town.stands, ...garden.posts, ...gardenSolids(land)] };
});
afterAll(() => { garden.dispose(); vi.unstubAllGlobals(); });

const outside = (p: Point): Place => ({ ...p, house: null, floor: 0 });

test('you can walk from town over the bridge and up the steps to the temple', () => {
  const door = { x: 0, z: land.top.z + land.temple.half + 2.6 };
  let at = outside({ x: 0, z: land.edge + 1 });
  let last = groundAt(plan, at);
  let highest = 0;
  for (let i = 0; at.z > door.z && i < 1500; i++) {
    at = step(plan, at, { x: 0, z: -0.1 });
    const high = groundAt(plan, at);
    if (at.z > land.bridge.to && at.z < land.bridge.from) highest = Math.max(highest, high);
    expect(Math.abs(high - last), `no wall in the way at ${at.z}`).toBeLessThan(0.25);
    last = high;
  }
  expect(at.z, 'you got there').toBeLessThanOrEqual(door.z);
  expect(highest).toBeGreaterThan(1.8);
  expect(last).toBeCloseTo(land.top.high, 0);
});

test('nobody walks on the water, not even with a click', () => {
  const way = wayTo(plan, outside({ x: -20, z: land.bridge.from + 1 }), { x: -20, z: land.bridge.to - 1 });
  expect(way.length).toBeGreaterThan(1);
  let at = outside({ x: -20, z: land.bridge.from + 1 });
  for (const next of way) for (let i = 0; i < 900 && Math.hypot(next.x - at.x, next.z - at.z) > 0.2; i++) {
    const far = Math.hypot(next.x - at.x, next.z - at.z);
    at = step(plan, at, { x: ((next.x - at.x) / far) * 0.1, z: ((next.z - at.z) / far) * 0.1 });
    if (Math.abs(at.x) > land.bridge.half) expect(shoreAt(land, at)).toBeGreaterThan(0.94);
  }
  expect(at.z).toBeLessThan(land.bridge.to);
});

test('the hill runs out into flat fields, and the ground never covers the water or the bridge', () => {
  for (let x = -84; x <= 84; x += 4) expect(hillAt(land, { x, z: land.edge - 142 })).toBeLessThan(-0.06);
  for (let z = land.pond.z - 12; z <= land.pond.z + 12; z += 0.5) for (let x = -30; x <= 30; x += 1) if (shoreAt(land, { x, z }) < 0.9) expect(hillAt(land, { x, z })).toBeLessThan(-0.5);
  for (let z = land.bridge.to; z <= land.bridge.from; z += 0.2) expect(archAt(land, z)).toBeGreaterThan(hillAt(land, { x: 0, z }) - 0.08);
});

test('no two trees are alike, and there are thousands of petals', () => {
  const petals = garden.group.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh && o.castShadow)[0]!;
  expect(petals.count).toBeGreaterThan(5000);
  const roll = dice(5);
  const shapes = Array.from({ length: 12 }, () => {
    const [parts, blossoms] = [new Parts(), new Blossoms()];
    cherry(parts, blossoms, 0, 0, 0, roll);
    const wood = new Box3().setFromObject(parts.bake());
    return [...wood.min.toArray(), ...wood.max.toArray()].map((n) => n.toFixed(2)).join();
  });
  expect(new Set(shapes).size).toBe(12);
});

test('drawing the reflection never uses up the shadows of the houses', () => {
  const seen: { due: boolean; y: number }[] = [];
  const gl = { shadowMap: { needsUpdate: true }, getRenderTarget: () => null, setRenderTarget: () => {}, clear: () => {}, render: (_: unknown, eye: PerspectiveCamera) => { seen.push({ due: gl.shadowMap.needsUpdate, y: eye.position.y }); } };
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 500);
  camera.position.set(6, 2, land.edge - 8);
  camera.lookAt(0, 0, land.pond.z);
  camera.updateMatrixWorld();
  garden.water.reflect(gl as unknown as WebGLRenderer, new Scene(), camera, true);
  expect(seen).toHaveLength(1);
  expect(seen[0]!.due).toBe(false);
  expect(seen[0]!.y).toBeLessThan(0);
  expect(gl.shadowMap.needsUpdate).toBe(true);
});

/** Every triangle of the garden that comes near the way of the film, as one small mesh, so looking for hits stays quick. */
function nearby(way: Vector3[]): Mesh {
  const REACH = 14;
  const close: number[] = [];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  garden.group.updateMatrixWorld(true);
  garden.group.traverse((o) => {
    if (!(o instanceof Mesh) || o instanceof InstancedMesh || o === garden.water.mesh) return;
    const at = o.geometry.attributes.position!;
    const index = o.geometry.index;
    const count = index?.count ?? at.count;
    for (let i = 0; i < count; i += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(at, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld));
      if (way.some((p) => p.distanceToSquared(a) < REACH ** 2)) close.push(...a.toArray(), ...b.toArray(), ...c.toArray());
    }
  });
  expect(close.length).toBeGreaterThan(9000);
  return new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(close, 3)), new MeshBasicMaterial({ side: DoubleSide }));
}

test('the film never goes through the ground, a wall or a trunk, and moves slowly', () => {
  const film = new Film(land);
  const wall = nearby(Array.from({ length: FILM_SECONDS + 1 }, (_, t) => film.shot(t).at));
  let last = film.shot(0);
  for (let t = 0.25; t <= FILM_SECONDS; t += 0.25) {
    const now = film.shot(t);
    const far = now.at.distanceTo(last.at);
    expect(far / 0.25, `speed at ${t}`).toBeLessThan(11);
    if (now.at.z < land.edge) expect(now.at.y, `height at ${t}`).toBeGreaterThan(Math.max(0, hillAt(land, now.at)) + 0.5);
    if (far > 1e-4) {
      const hit = new Raycaster(last.at, now.at.clone().sub(last.at).normalize(), 0, far + 0.3).intersectObject(wall);
      expect(hit.length, `something in the way at ${t} s, ${now.at.toArray().map((n) => n.toFixed(1))}`).toBe(0);
    }
    last = now;
  }
  expect(film.shot(0).dusk).toBe(0);
  expect(film.shot(FILM_SECONDS).dusk).toBe(1);
  // It ends on the temple.
  const { look } = film.shot(FILM_SECONDS);
  expect(Math.hypot(look.x, look.z - land.top.z)).toBeLessThan(0.1);
}, 40_000);
