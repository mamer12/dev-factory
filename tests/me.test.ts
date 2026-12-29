import { expect, test } from 'vitest';
import { ME, readMe, surprise } from '../web/src/town/me.ts';
import { CHARACTERS } from '../web/src/town/wardrobe.ts';

test('your character comes back as you left it, also from before there was more to choose', () => {
  const mine = { ...ME, body: 7, outfit: '#2f6fed', hat: 'crown' as const, glasses: true, height: 0.92, hair: 'curly' as const };
  expect(readMe(JSON.stringify(mine))).toEqual(mine);
  expect(readMe(null, '4')).toEqual({ ...ME, body: 4 });
  expect(readMe(null)).toEqual(ME);
});

test('anything odd goes back to normal', () => {
  expect(readMe('{nonsense', '3').body).toBe(3);
  expect(readMe('null')).toEqual(ME);
  expect(readMe(JSON.stringify({ body: 9999, outfit: 'url(evil)', height: 40, hat: 'ship', hair: 3, skin: '#12', glasses: 'yes' }))).toEqual({ ...ME, body: 9999 % CHARACTERS });
});

test('endless and negative numbers still give someone who exists', () => {
  expect(readMe('{"body":1e999}').body).toBe(0);
  expect(readMe(null, '-3').body).toBe(3);
});

test('a surprise is always someone who can be shown', () => {
  for (let i = 0; i < 40; i++) { const me = surprise(); expect(readMe(JSON.stringify(me))).toEqual(me); }
  expect(surprise(() => 0.999).body).toBe(CHARACTERS - 1);
});
