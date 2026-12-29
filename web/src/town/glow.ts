import * as T from 'three';
import type { State } from '../../../shared/types.ts';
import { HOUSE, STOREY } from './plan.ts';

const paint = (color: number, opacity: number): T.MeshBasicMaterial => new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
const RINGS: Partial<Record<State, T.MeshBasicMaterial>> = { working: paint(0x22c55e, 0.85), waiting_helper: paint(0xf59e0b, 0.85), needs_you: paint(0xef4444, 0.9) };
export type Band = 'busy' | 'needs';
const BANDS: Readonly<Record<Band, T.MeshBasicMaterial>> = { busy: paint(0x22c55e, 1), needs: paint(0xef4444, 1) };
const WIDE = 0.24;

/** A coloured ring on the floor around someone who is busy or needs you. Null for everyone else. */
export function ringFor(state: State): T.Mesh | null {
  const material = RINGS[state];
  if (!material) return null;
  const ring = new T.Mesh(new T.RingGeometry(0.62, 0.78, 40), material);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 2;
  return ring;
}

/** Measured from the foot of the building. A bright line around a floor where someone is at work or needs you, seen from the street and from above. */
export function bandAround(floor: number, kind: Band): T.Group {
  const band = new T.Group();
  band.name = kind;
  const [w, d, y] = [HOUSE.w + WIDE, HOUSE.d + WIDE, (floor + 1) * STOREY - 0.12];
  for (const [long, deep, x, z] of [[w + WIDE, WIDE, 0, d / 2], [w + WIDE, WIDE, 0, -d / 2], [WIDE, d, w / 2, 0], [WIDE, d, -w / 2, 0]] as const) {
    const bar = new T.Mesh(new T.BoxGeometry(long, 0.16, deep), BANDS[kind]);
    bar.position.set(x, y, z);
    band.add(bar);
  }
  return band;
}
