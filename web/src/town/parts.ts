import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Box } from './plan.ts';
import { layOut, material, type MaterialName } from './textures.ts';

export interface Hole { x: number; y: number; w: number; h: number }

const place = new T.Matrix4();
const turn = new T.Quaternion();
const UP = new T.Vector3(0, 1, 0);
const ONE = new T.Vector3(1, 1, 1);

/** Collects shapes and bakes them into one mesh per material, so a whole building is a handful of draws. */
export class Parts {
  readonly #by = new Map<MaterialName, T.BufferGeometry[]>();
  /** What nobody can walk or ride through: trunks, posts, benches. */
  readonly posts: Box[] = [];

  post(x: number, z: number, w: number, d = w): this { this.posts.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 }); return this; }

  /** `own` keeps the shape's own texture layout instead of measuring in metres. */
  add(name: MaterialName, g: T.BufferGeometry, x = 0, y = 0, z = 0, yaw = 0, own = false): this {
    const plain = g.index ? g.toNonIndexed() : g;
    for (const key of Object.keys(plain.attributes)) if (key !== 'position' && key !== 'normal' && !(own && key === 'uv')) plain.deleteAttribute(key);
    plain.applyMatrix4(place.compose(new T.Vector3(x, y, z), turn.setFromAxisAngle(UP, yaw), ONE));
    if (!own) layOut(plain, name);
    this.#by.set(name, [...(this.#by.get(name) ?? []), plain]);
    return this;
  }

  /** x and z are the middle, y is the bottom. */
  box(name: MaterialName, w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0): this { return this.add(name, new T.BoxGeometry(w, h, d), x, y + h / 2, z, yaw); }
  soft(name: MaterialName, w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0, r = 0.06): this { return this.add(name, new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), x, y + h / 2, z, yaw); }
  tube(name: MaterialName, r: number, h: number, x: number, y: number, z: number, top = r, sides = 14): this { return this.add(name, new T.CylinderGeometry(top, r, h, sides), x, y + h / 2, z); }
  /** Flat on the ground, looking up. */
  ground(name: MaterialName, w: number, d: number, x: number, y: number, z: number): this { return this.add(name, new T.PlaneGeometry(w, d).rotateX(-Math.PI / 2), x, y, z); }

  /** A wall of width `w` with openings. Holes are measured from the middle of the bottom edge. */
  wall(name: MaterialName, w: number, h: number, thick: number, holes: readonly Hole[], x: number, y: number, z: number, yaw: number): this {
    const shape = new T.Shape([new T.Vector2(-w / 2, 0), new T.Vector2(w / 2, 0), new T.Vector2(w / 2, h), new T.Vector2(-w / 2, h)]);
    for (const o of holes) {
      const [l, r, b, t] = [o.x - o.w / 2, o.x + o.w / 2, Math.max(0.001, o.y), o.y + o.h];
      shape.holes.push(new T.Path([new T.Vector2(l, b), new T.Vector2(l, t), new T.Vector2(r, t), new T.Vector2(r, b)]));
    }
    const g = thick > 0 ? new T.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }) : new T.ShapeGeometry(shape);
    return this.add(name, g, x, y, z, yaw);
  }

  bake(shadow = true): T.Group {
    const group = new T.Group();
    for (const [name, list] of this.#by) {
      const g = mergeGeometries(list);
      if (!g) throw new Error(`Could not join the ${name} parts`);
      list.forEach((p) => p.dispose());
      const mesh = new T.Mesh(g, material(name));
      const solid = name !== 'glass' && name !== 'pool' && !(mesh.material instanceof T.MeshBasicMaterial || mesh.material instanceof T.ShaderMaterial);
      mesh.castShadow = shadow && solid;
      mesh.receiveShadow = solid;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    this.#by.clear();
    return group;
  }
}

/** Frees what a baked group owns. Materials are shared and stay. */
export function discard(group: T.Object3D): void {
  group.removeFromParent();
  group.traverse((o) => { if (o instanceof T.InstancedMesh) o.dispose(); if (o instanceof T.Mesh) { o.geometry.dispose(); if (o.userData.own) { (o.material as T.MeshBasicMaterial).map?.dispose(); (o.material as T.Material).dispose(); } } });
}
