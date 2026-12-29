import type { Hair } from './costume.ts';
import { CHARACTERS } from './wardrobe.ts';

export const HATS = ['none', 'cap', 'party', 'crown'] as const;
export type Hat = (typeof HATS)[number];
export const HAIRS: readonly Hair[] = ['cap', 'side', 'curly', 'bun', 'long', 'hijab'];

/** Your own character. An empty text means: as the character comes. */
export interface Me {
  body: number; outfit: string; height: number; hat: Hat; glasses: boolean; headphones: boolean;
  /** These four only show on the sculpted people of the cartoon and miniature looks. */
  hair: Hair | ''; hairColor: string; skin: string; trousers: string;
}
export const ME: Me = { body: 0, outfit: '', height: 1, hat: 'none', glasses: false, headphones: false, hair: '', hairColor: '', skin: '', trousers: '' };

export const SHORTEST = 0.88;
export const TALLEST = 1.12;
export const OUTFITS = ['#2f6fed', '#0f9d8a', '#3b8f3e', '#e0a100', '#e2592f', '#d63a6a', '#7a56cf', '#5b6472', '#f1efe9'] as const;
export const TROUSERS = ['#33415c', '#23262e', '#5a4634', '#2f5b52', '#8a8f99', '#c9b48c'] as const;
export const SKINS = ['#f5d3b3', '#e6b58c', '#d09a6c', '#b57f55', '#8d5b3c', '#5e3b28'] as const;
export const HAIR_COLORS = ['#17120f', '#4a2a18', '#8a5a2e', '#d6a94a', '#b8462a', '#c9ccd2', '#0f7c6d', '#c93565', '#2a5be0'] as const;

const isColour = (v: unknown): v is string => typeof v === 'string' && /^(#[0-9a-f]{6})?$/i.test(v);
const oneOf = <V>(all: readonly V[], v: unknown, usual: V): V => all.find((a) => a === v) ?? usual;

/** Always someone who exists. Endless and missing numbers become the first one. */
const bodyOf = (v: unknown): number => Math.abs(Math.trunc(Number(v))) % CHARACTERS || 0;

/** What this browser remembered, with anything odd put back to normal. `old` is the number from before there was more to choose. */
export function readMe(kept: string | null, old: string | null = null): Me {
  const first = { ...ME, body: bodyOf(old) };
  if (!kept) return first;
  try {
    const v = JSON.parse(kept) as Partial<Record<keyof Me, unknown>> | null;
    if (typeof v !== 'object' || v === null) return first;
    const colour = (c: unknown): string => (isColour(c) ? c : '');
    const height = Number(v.height);
    return {
      body: bodyOf(v.body), outfit: colour(v.outfit), height: height >= SHORTEST && height <= TALLEST ? height : 1,
      hat: oneOf(HATS, v.hat, 'none'), glasses: v.glasses === true, headphones: v.headphones === true,
      hair: oneOf<Hair | ''>(HAIRS, v.hair, ''), hairColor: colour(v.hairColor), skin: colour(v.skin), trousers: colour(v.trousers),
    };
  } catch { return first; }
}

/** Someone new, for people who would rather be surprised. */
export function surprise(roll: () => number = Math.random): Me {
  const pick = <V>(all: readonly V[]): V => all[Math.floor(roll() * all.length)]!;
  return {
    body: Math.floor(roll() * CHARACTERS), outfit: pick(['', ...OUTFITS]), height: Math.round((SHORTEST + roll() * (TALLEST - SHORTEST)) * 50) / 50,
    hat: pick(['none', 'none', ...HATS]), glasses: roll() < 0.35, headphones: roll() < 0.25,
    hair: pick(HAIRS), hairColor: pick(HAIR_COLORS), skin: pick(SKINS), trousers: pick(TROUSERS),
  };
}
