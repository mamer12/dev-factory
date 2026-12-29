import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import { HOUSE, RECEPTION, SHELF, WALL_THICK } from './plan.ts';
import type { Parts } from './parts.ts';
import { signTexture } from './textures.ts';
import type { Seat } from './seating.ts';

/** The receptionist is part of the building, not one of your agents. Everything said there comes from the files. */
export const HOST: Agent = {
  id: 'reception', name: 'Noor', rank: 'member', level: 'staff', model: '', role: 'Reception', state: 'quiet', doing: '', activity: '',
  assignedBy: null, startedAt: 0, lastActiveAt: 0, helpers: 0, reach: 'copy', memoryTokens: null, repeats: 1,
};
export const HOST_SEAT: ReadonlyMap<string, Seat> = new Map([[HOST.id, { floor: 0, index: 0, zone: 'welcome', level: 'staff' }]]);

const ROWS = [0.12, 0.8, 1.48] as const;
const PER_ROW = 6;
const MOST = ROWS.length * PER_ROW;
const BOX = new T.BoxGeometry(1, 1, 1);
const PAPERS = ['#d9a05b', '#c98a45', '#e8b978', '#f2705c', '#2fa79a', '#f3b532'].map((color) => new T.MeshStandardMaterial({ color, roughness: 0.85 }));
const TAPE = new T.MeshStandardMaterial({ color: '#fff4dc', roughness: 0.6 });

export function furnish(p: Parts): void {
  p.soft('deskWood', RECEPTION.w, 1.05, 0.12, RECEPTION.x, 0, RECEPTION.z + 0.34, 0, 0.02).soft('whitePaint', RECEPTION.w + 0.1, 0.05, RECEPTION.d, RECEPTION.x, 1.05, RECEPTION.z, 0, 0.02);
  p.soft('blackPlastic', 0.5, 0.32, 0.022, RECEPTION.x + 1.1, 1.18, RECEPTION.z + 0.05, 0.4, 0.01).box('metal', 0.18, 0.09, 0.14, RECEPTION.x + 1.1, 1.1, RECEPTION.z + 0.05, 0.4);
  p.tube('brass', 0.055, 0.03, RECEPTION.x - 1.1, 1.1, RECEPTION.z + 0.1, 0.05, 20).add('brass', new T.SphereGeometry(0.045, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), RECEPTION.x - 1.1, 1.13, RECEPTION.z + 0.1);
  const { x, z, w, d } = SHELF;
  for (const s of [-1, 0, 1]) p.box('deskWood', 0.05, 2.2, d, x + (s * w) / 2, 0, z);
  for (const y of [...ROWS, 2.16]) p.box('deskWood', w, 0.04, d, x, y - 0.04, z);
}

/** The parcels on the shelf. The newest stand at eye height. */
export function parcelsOn(group: T.Group): (n: number) => void {
  const all = Array.from({ length: MOST }, (_, i) => {
    const row = [1, 2, 0][Math.floor(i / PER_ROW)]!;
    const place = i % PER_ROW;
    const [w, h, deep] = [0.34 + ((i * 7) % 4) * 0.045, 0.2 + ((i * 5) % 4) * 0.075, 0.3];
    const box = new T.Mesh(BOX, PAPERS[(i * 5) % PAPERS.length]);
    box.scale.set(w, h, deep);
    box.position.set(SHELF.x - SHELF.w / 2 + 0.36 + (place * (SHELF.w - 0.72)) / (PER_ROW - 1), ROWS[row]! + h / 2, SHELF.z + 0.02);
    box.rotation.y = (((i * 13) % 5) - 2) * 0.05;
    const tape = new T.Mesh(BOX, TAPE);
    tape.scale.set(0.16, 1.01, 1.01);
    box.add(tape);
    box.visible = false;
    group.add(box);
    return box;
  });
  return (n) => all.forEach((box, i) => { box.visible = i < n; });
}

/** A small sign over the shelf. */
export function shelfSign(): T.Mesh {
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 0.36), new T.MeshStandardMaterial({ map: signTexture('Deliveries', '#fffaf0', null, 768, 138), transparent: true, roughness: 0.7 }));
  mesh.userData.own = true;
  mesh.position.set(SHELF.x, 2.42, -HOUSE.d / 2 + WALL_THICK + 0.04);
  return mesh;
}
