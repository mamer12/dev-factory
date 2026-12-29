import * as T from 'three';
import type { Garden } from './land.ts';

/** One slow camera move through the calm town: gate, water, bridge, blossom, stones, temple, gold, and back over the pond at sunset. */
export const FILM_SECONDS = 58;
/** When the light starts to turn, and when the sun is down, as parts of the film. */
const TURNS = { from: 0.3, to: 0.92 } as const;

/** Part of the film in which it gathers speed, and slows down again. */
const SOFT = 0.06;

/** Where the camera is and what it looks at, measured from the edge of town. */
const STATIONS: readonly (readonly [number, number, number, number, number, number])[] = [
  [0.4, 2.2, 31, 0, 7, -40],
  [0.2, 2.5, 10, 0, 6.5, -60],
  [-4.5, 2.1, -9, 0, 3.4, -50],
  [-12.5, 1.25, -21, -1, 1.6, -34],
  [-10, 1.7, -34.5, 3, 3, -48],
  [-5.4, 3.4, -45.5, 0.5, 7.5, -66],
  [4.6, 8.2, -57, 0.5, 13, -80],
  [11.5, 14.5, -69, 0, 17, -86],
  [16, 21, -77, 0, 23.5, -86],
  [4, 26.5, -64, 0, 21, -86],
  [-19, 14, -34, -1, 13, -82],
  [-9.5, 2.4, -19.5, 0, 9, -86],
];
const LAST = STATIONS.length - 1;

export interface Shot { at: T.Vector3; look: T.Vector3; /** 0 by day, 1 at sunset. */ dusk: number }

const curve = (from: number, z: number): T.CatmullRomCurve3 => new T.CatmullRomCurve3(STATIONS.map((s) => new T.Vector3(s[from], s[from + 1], s[from + 2]! + z)), false, 'centripetal');

export class Film {
  readonly #at: T.CatmullRomCurve3;
  readonly #look: T.CatmullRomCurve3;
  constructor(g: Pick<Garden, 'edge'>) { this.#at = curve(0, g.edge); this.#look = curve(3, g.edge); }

  /** It starts and ends softly. */
  shot(seconds: number): Shot {
    const t = T.MathUtils.clamp(seconds / FILM_SECONDS, 0, 1);
    const eased = t < SOFT ? (t * t) / (2 * SOFT) : t > 1 - SOFT ? 1 - ((1 - t) * (1 - t)) / (2 * SOFT) : SOFT / 2 + ((t - SOFT) * (1 - SOFT)) / (1 - 2 * SOFT);
    return { at: this.#at.getPoint(eased), look: this.#look.getPoint(eased), dusk: T.MathUtils.smoothstep(t, TURNS.from, TURNS.to) };
  }

  /** Would something that grows here hide the temple while the camera goes around it? */
  static hides(edge: number, x: number, z: number): boolean {
    const film = views.get(edge) ?? new Film({ edge });
    views.set(edge, film);
    for (let part = AROUND.from; part <= AROUND.to; part += 0.01) {
      const [a, b] = [film.#at.getPoint(part), film.#look.getPoint(part)];
      const [dx, dz] = [b.x - a.x, b.z - a.z];
      const along = T.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      if (Math.hypot(a.x + dx * along - x, a.z + dz * along - z) < 3) return true;
    }
    return false;
  }

  /** How close the camera comes to a spot, so that nothing grows in its way. */
  static clear(edge: number, x: number, z: number): number {
    const path = lanes.get(edge) ?? curve(0, edge).getPoints(LAST * 12);
    lanes.set(edge, path);
    return Math.min(...path.map((p) => (p.y > 13 ? Infinity : Math.hypot(p.x - x, p.z - z))));
  }
}
/** The part of the way from the last steps up to the roof. */
const AROUND = { from: 0.5, to: 0.72 } as const;
const views = new Map<number, Film>();
const lanes = new Map<number, T.Vector3[]>();
