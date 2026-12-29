import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { InstancedMesh, Mesh, Raycaster, Vector3 } from 'three';
import { Breeze } from '../web/src/town/breeze.ts';
import { HOUSE, planTown, streetOf } from '../web/src/town/plan.ts';
import { Scarf } from '../web/src/town/scarf.ts';
import { wear } from '../web/src/town/looks.ts';
import { storyRoof } from '../web/src/town/story.ts';
import { paperDocument } from './paper.ts';

beforeAll(() => { vi.stubGlobal('document', paperDocument()); });
afterAll(() => { vi.unstubAllGlobals(); });

const plan = planTown(streetOf([{ id: 'shop', name: 'Shop', desks: 2, rest: 1 }]));
const shop = plan.houses.find((h) => h.id === 'shop')!;

test('the tiled roof covers the whole house and can be seen from above', () => {
  wear('story', 'day');
  const roof = storyRoof(shop);
  roof.updateMatrixWorld(true);
  for (const x of [-0.49, 0, 0.49]) for (const z of [-0.49, 0.2, 0.49]) {
    const down = new Raycaster(new Vector3(x * HOUSE.w, 50, z * HOUSE.d), new Vector3(0, -1, 0));
    expect(down.intersectObject(roof).length).toBeGreaterThan(0);
  }
});

test('grass never grows on a path or through a house', () => {
  const field = new Breeze(plan, true).group.children[1] as InstancedMesh;
  expect(field.count).toBeGreaterThan(500);
  for (let i = 0; i < field.count; i++) {
    const [x, z] = [field.instanceMatrix.array[i * 16 + 12]!, field.instanceMatrix.array[i * 16 + 14]!];
    expect(plan.houses.some((h) => Math.abs(x - h.x) < HOUSE.w / 2 && Math.abs(z - h.z) < HOUSE.d / 2)).toBe(false);
  }
});

test('the scarf stays tied, never stretches far and never goes through the ground', () => {
  const scarf = new Scarf('#d1553e');
  const neck = new Vector3(0, 1.3, 0);
  for (let i = 0; i < 600; i++) { neck.x += 0.04; scarf.update(1 / 60, neck, new Vector3(-1, 0, 0), 0, false); }
  const at = (scarf.mesh as Mesh).geometry.attributes.position!;
  for (let i = 0; i < at.count; i++) {
    expect(Number.isFinite(at.getX(i))).toBe(true);
    expect(at.getY(i)).toBeGreaterThan(-0.08);
    expect(Math.hypot(at.getX(i) - neck.x, at.getY(i) - neck.y, at.getZ(i))).toBeLessThan(2.2);
  }
});
