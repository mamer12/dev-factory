import { describe, expect, test } from 'vitest';
import { spread, TAG_HEIGHT, type Place, type Wish } from '../web/src/town/spread.ts';

describe('name tags', () => {
  const wish = (id: string, x: number, y: number, more: Partial<Wish> = {}): Wish => ({ id, x, y, full: 100, short: 50, rank: 2, climb: 3, mustRead: false, ...more });
  const box = (w: Wish, p: Place) => { const half = (p.size === 'full' ? w.full! : p.size === 'short' ? w.short : 13) / 2; return { l: w.x - half, r: w.x + half, t: w.y - p.lift - (p.size === 'dot' ? 13 : TAG_HEIGHT), b: w.y - p.lift }; };

  test('a crowd never covers a readable name', () => {
    const crowd = Array.from({ length: 12 }, (_, i) => wish(`${i}`, i * 22, 200 + (i % 3) * 6));
    const placed = spread(crowd, new Map());
    const read = crowd.filter((w) => placed.get(w.id)!.size !== 'dot').map((w) => box(w, placed.get(w.id)!));
    expect(read.length).toBeGreaterThan(3);
    for (const [i, a] of read.entries()) for (const b of read.slice(i + 1)) expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b).toBe(false);
  });

  test('tags hold still when people barely move', () => {
    const at = (dx: number) => [wish('a', 100, 200), wish('b', 140 + dx, 203)];
    const first = spread(at(0), new Map());
    expect(spread(at(1), first)).toEqual(first);
  });

  test('a quiet tag never shows more than the name', () => {
    expect(spread([wish('a', 0, 0, { full: null })], new Map([['a', { size: 'full', lift: 0 }]])).get('a')!.size).toBe('short');
  });

  test('the chosen person is always readable', () => {
    const placed = spread([wish('sign', 0, 0, { rank: 1 }), wish('me', 0, 0, { rank: 0, mustRead: true, climb: 0 })], new Map());
    expect(placed.get('me')).toEqual({ size: 'full', lift: 0 });
  });
});
