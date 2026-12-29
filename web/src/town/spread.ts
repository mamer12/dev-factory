/** Pure label placement: keeps name tags from covering each other. No DOM here. */

export type Size = 'full' | 'short' | 'dot';
export interface Wish { id: string; x: number; y: number; /** Null when only the name should show. */ full: number | null; short: number; rank: number; /** How many rows it may climb before it shrinks. */ climb: number; mustRead: boolean }
export interface Place { size: Size; lift: number }

export const TAG_HEIGHT = 23;
const DOT = 13;
const ROW = TAG_HEIGHT + 2;
const AIR = 3;

interface Box { l: number; r: number; t: number; b: number }

function boxOf(w: Wish, p: Place): Box {
  const wide = (p.size === 'full' ? w.full ?? w.short : p.size === 'short' ? w.short : DOT) / 2 + AIR / 2;
  return { l: w.x - wide, r: w.x + wide, t: w.y - p.lift - (p.size === 'dot' ? DOT : TAG_HEIGHT), b: w.y - p.lift };
}

const hits = (a: Box, b: Box): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

/** Lower rank goes first, then whoever is nearest the viewer. What a tag did last time is tried first, so tags do not flicker. */
export function spread(wishes: readonly Wish[], before: ReadonlyMap<string, Place>): Map<string, Place> {
  const taken: Box[] = [];
  const out = new Map<string, Place>();
  for (const w of wishes.toSorted((a, b) => a.rank - b.rank || b.y - a.y)) {
    const rows = Array.from({ length: w.climb + 1 }, (_, i) => i * ROW);
    const options: Place[] = (w.full === null ? ['short'] as const : ['full', 'short'] as const).flatMap((size) => rows.map((lift) => ({ size, lift })));
    const free = (p: Place): boolean => { const box = boxOf(w, p); return !taken.some((t) => hits(t, box)); };
    const last = before.get(w.id);
    const best = options.find(free);
    // Stay put unless the better spot really is better: a fuller tag or two rows lower.
    const stay = last && last.size !== 'dot' && (last.size === 'short' || w.full !== null) && last.lift <= w.climb * ROW && free(last) && (!best || (best.size === last.size && last.lift - best.lift < ROW * 2));
    const place = stay ? last : best ?? (w.mustRead ? { size: w.full === null ? 'short' : 'full', lift: 0 } as const : { size: 'dot', lift: 0 } as const);
    taken.push(boxOf(w, place));
    out.set(w.id, place);
  }
  return out;
}
