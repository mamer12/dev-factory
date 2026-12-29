import { expect, test, vi } from 'vitest';
import { carryOver, saved } from '../web/src/saved.ts';

test('an evening look from before becomes the realistic look in the evening', () => {
  const kept = new Map([['diwan.style', 'evening']]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  carryOver();
  expect([saved('style'), saved('time')]).toEqual(['real', 'evening']);
  kept.set('dev-factory.time', 'night');
  carryOver();
  expect(saved('time')).toBe('night');
  vi.unstubAllGlobals();
});
