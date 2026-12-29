import * as T from 'three';
import { ball, lump, type Piece, SHINY } from './lump.ts';
import type { Hat } from './me.ts';

const INK = '#22252e';
/** The middle of the head seen from between the eyes, in metres. */
const MIDDLE = { y: 0.012, z: -0.082 };

const HAT: Readonly<Record<Exclude<Hat, 'none'>, () => Piece[]>> = {
  cap: () => [
    [new T.SphereGeometry(0.122, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.86, 1, 1.06).translate(0, 0.034, MIDDLE.z - 0.006), '#d8343f'],
    [new T.CylinderGeometry(0.09, 0.09, 0.008, 28, 1, false, -Math.PI / 2, Math.PI).scale(0.9, 1, 1.05).rotateX(0.16).translate(0, 0.036, 0.022), '#b3242f'], [ball(0.011, 0, 0.156, MIDDLE.z - 0.006), '#b3242f'],
  ],
  party: () => [
    [new T.ConeGeometry(0.062, 0.18, 28).translate(0, 0.196, MIDDLE.z), '#7a56cf'], [new T.TorusGeometry(0.047, 0.006, 8, 28).rotateX(Math.PI / 2).translate(0, 0.152, MIDDLE.z), '#ffc843'],
    [new T.TorusGeometry(0.029, 0.006, 8, 28).rotateX(Math.PI / 2).translate(0, 0.203, MIDDLE.z), '#ffc843'], [ball(0.02, 0, 0.292, MIDDLE.z), '#ff6b52'],
  ],
  crown: () => [
    [new T.CylinderGeometry(0.083, 0.076, 0.034, 32, 1, true).translate(0, 0.118, MIDDLE.z), '#f2b705'], [new T.CylinderGeometry(0.081, 0.074, 0.034, 32, 1, true).scale(-1, 1, 1).translate(0, 0.118, MIDDLE.z), '#c78f00'],
    ...Array.from({ length: 7 }, (_, i): Piece[] => { const a = (i / 7) * Math.PI * 2; const [x, z] = [Math.sin(a) * 0.082, Math.cos(a) * 0.082 + MIDDLE.z]; return [[new T.ConeGeometry(0.018, 0.045, 12).translate(x, 0.155, z), '#f2b705'], [ball(0.008, x, 0.18, z), '#e2592f']]; }).flat(),
  ],
};

const glasses = (): Piece[] => [-1, 1].flatMap((s): Piece[] => [
  [new T.TorusGeometry(0.0225, 0.0028, 8, 28).scale(1.12, 0.95, 1).translate(s * 0.032, -0.003, 0.021), INK],
  [new T.BoxGeometry(0.0035, 0.004, 0.1).rotateY(s * -0.1).translate(s * 0.063, 0, -0.028), INK],
]).concat([[new T.BoxGeometry(0.018, 0.0035, 0.0035).translate(0, 0.004, 0.024), INK]]);

const headphones = (): Piece[] => [
  [new T.TorusGeometry(0.098, 0.0075, 10, 32, Math.PI).scale(0.86, 1.12, 1).translate(0, MIDDLE.y, MIDDLE.z), '#ff6b52'],
  ...[-1, 1].flatMap((s): Piece[] => [[ball(0.03, s * 0.086, MIDDLE.y - 0.012, MIDDLE.z, 0.55, 1.15, 1), INK], [ball(0.018, s * 0.1, MIDDLE.y - 0.012, MIDDLE.z, 0.35, 1, 1), '#ff6b52']]),
];

/** What you wear on your head. The zero point is between the eyes, looking to +z, at the size of a real head. */
export function extrasFor(what: { hat: Hat; glasses: boolean; headphones: boolean }): T.Mesh | null {
  const pieces = [...(what.hat === 'none' ? [] : HAT[what.hat]()), ...(what.glasses ? glasses() : []), ...(what.headphones ? headphones() : [])];
  return pieces.length ? new T.Mesh(lump(...pieces), SHINY) : null;
}
