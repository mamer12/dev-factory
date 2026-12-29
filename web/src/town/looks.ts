import type { MaterialName } from './textures.ts';
import type { Time } from './hours.ts';

export type Style = 'real' | 'story' | 'cartoon' | 'mini';
export const STYLES: readonly { id: Style; name: string; says: string }[] = [
  { id: 'real', name: 'Realistic', says: 'Real people and materials' },
  { id: 'story', name: 'Story', says: 'Calm, paper houses and mist' },
  { id: 'cartoon', name: 'Cartoon', says: 'Bright and playful' },
  { id: 'mini', name: 'Miniature', says: 'A soft little model town' },
];

type Palette = Readonly<Partial<Record<MaterialName, string>>>;
interface Air { sky: number; fill: number; exposure: number }

/** Everything that differs between two looks. The city, the desks and the rules are always the same. */
export interface Look {
  /** The calm town has other roofs, trees and hills. Where things stand never changes. */
  land: 'city' | 'story';
  people: 'real' | 'toy';
  /** Plain colours instead of photographic surfaces. */
  palette: Palette | null;
  walls: readonly MaterialName[];
  skyline: readonly MaterialName[];
  /** 'day' is a simulated sky. Otherwise three colours from the top down to the horizon. */
  sky: 'day' | readonly [string, string, string];
  clouds: string | null;
  sun: { color: string; power: number; from: readonly [number, number, number] };
  fill: { sky: string; ground: string };
  haze: { color: string; near: number; far: number };
  air: { out: Air; in: Air };
  tone: 'film' | 'clean';
  /** Street lamps are on and some city windows are lit. */
  night: boolean;
  /** Stars and a moon. Without them the light comes from the sun. */
  stars: boolean;
  traffic: boolean;
  /** How far bright things shine beyond their edge. 0 draws the picture as it is. */
  bloom: number;
}

const REAL_WALLS = ['brickRed', 'brickSand', 'render', 'darkPanel', 'brickRed', 'concrete', 'brickSand', 'render'] as const;
const PAINTED = ['wallCoral', 'wallTeal', 'wallSun', 'wallBlue', 'wallPlum', 'render', 'wallLeaf', 'brickRed'] as const;

const CARTOON: Palette = {
  brickRed: '#f4694b', brickSand: '#ffc64f', concrete: '#fff3df', render: '#fff0d6', darkPanel: '#42518c', asphalt: '#626d94', paving: '#f6e4cb', grass: '#86d05f',
  plaster: '#fff4e2', floorWood: '#f3c48d', deskWood: '#e79d5a', carpet: '#e9cfae', ceiling: '#fffaf0', bark: '#9c6547',
  clothTeal: '#16b3a3', clothCoral: '#ff6b52', clothSun: '#ffbe2e', clothBlue: '#3f7dff', clothPlum: '#9c62ea', clothLeaf: '#6cc247',
  wallTeal: '#25bfae', wallCoral: '#ff7d68', wallSun: '#ffc843', wallBlue: '#5590ff', wallPlum: '#a877f0', wallLeaf: '#85d162',
  metal: '#c8d1df', blackMetal: '#39457a', whitePlastic: '#ffffff', blackPlastic: '#2c3663', whitePaint: '#ffffff', yellowPaint: '#ffcf33',
  leaves: '#43b86a', leavesDark: '#2b9b66', blossom: '#ff8fb0', terracotta: '#f0794f', ceramic: '#ffffff', leather: '#c9713f', brass: '#ffc75a', darkRoom: '#5f9fe8',
};
const MINI: Palette = {
  brickRed: '#eeb7a4', brickSand: '#f1d9b0', concrete: '#fffaf4', render: '#fff1e6', darkPanel: '#b9c4d6', asphalt: '#c3c8e2', paving: '#fff4ec', grass: '#c4e6bd',
  plaster: '#fcf4e9', floorWood: '#efd9bd', deskWood: '#e2bf98', carpet: '#eadccb', ceiling: '#fffaf3', bark: '#c9a88d',
  clothTeal: '#7cc4b8', clothCoral: '#f0957f', clothSun: '#f3cd7c', clothBlue: '#8fb0e6', clothPlum: '#bfa1dc', clothLeaf: '#aacd8c',
  wallTeal: '#9fe0d3', wallCoral: '#ffb3a3', wallSun: '#ffe09a', wallBlue: '#aecbff', wallPlum: '#d6bdf5', wallLeaf: '#c5e8a6',
  metal: '#dcdad8', blackMetal: '#8d8795', whitePlastic: '#fffdf9', blackPlastic: '#6d6878', whitePaint: '#fffdf8', yellowPaint: '#f3cf78',
  leaves: '#8fd3a1', leavesDark: '#6fc0a0', blossom: '#ffb0c0', terracotta: '#e3a183', ceramic: '#fffdf9', leather: '#d5a988', brass: '#e8c98c', darkRoom: '#9fb3c9',
};

const STORY: Palette = {
  brickRed: '#e9d6bb', brickSand: '#ecdcc2', concrete: '#aeaaa0', render: '#f3e8d5', darkPanel: '#6a5a50', asphalt: '#ecdfc3', paving: '#d8ccb3', grass: '#c3c596',
  plaster: '#f6ecda', floorWood: '#d6b387', deskWood: '#a8764d', carpet: '#c5c49b', ceiling: '#eadcc4', bark: '#5d4336', roofTile: '#667c92',
  clothTeal: '#5f8f8a', clothCoral: '#d1553e', clothSun: '#dda64b', clothBlue: '#4c678f', clothPlum: '#86607c', clothLeaf: '#87975c',
  wallTeal: '#8fb0a6', wallCoral: '#d98f78', wallSun: '#e4c284', wallBlue: '#8199ae', wallPlum: '#a88ca0', wallLeaf: '#abb488',
  metal: '#b7b0a4', blackMetal: '#4d392f', whitePlastic: '#f7f0e4', blackPlastic: '#3d3a40', whitePaint: '#fbeee6', yellowPaint: '#dcae5a',
  leaves: '#7fa07f', leavesDark: '#658a78', blossom: '#f7aebb', blossomPale: '#ffd6dc', terracotta: '#b66a4c', ceramic: '#f7f1e6', leather: '#9a6647', brass: '#c9a05c', darkRoom: '#f0e2c6',
};

const DAYS: Readonly<Record<Style, Look>> = {
  real: {
    land: 'city', people: 'real', palette: null, walls: REAL_WALLS, skyline: ['concrete', 'render', 'brickSand', 'darkPanel'], sky: 'day', clouds: null,
    sun: { color: '#ffe9c9', power: 3.4, from: [0.62, 0.56, 0.55] }, fill: { sky: '#fff1dc', ground: '#b08a62' }, haze: { color: '#c9d6dc', near: 70, far: 330 },
    air: { out: { sky: 0.5, fill: 0.35, exposure: 0.6 }, in: { sky: 0.2, fill: 0.95, exposure: 0.72 } }, tone: 'film', night: false, stars: false, traffic: false, bloom: 0,
  },
  story: {
    land: 'story', people: 'toy', palette: STORY, walls: ['render', 'brickSand', 'render', 'plaster'], skyline: ['render'], sky: ['#5b9cc9', '#a9d0dc', '#f3ead6'], clouds: null,
    sun: { color: '#ffe9c4', power: 3.1, from: [-0.62, 0.62, -0.42] }, fill: { sky: '#eef0e6', ground: '#d9b98f' }, haze: { color: '#f2dfc6', near: 26, far: 210 },
    air: { out: { sky: 0.35, fill: 1.7, exposure: 0.92 }, in: { sky: 0.22, fill: 1.85, exposure: 0.9 } }, tone: 'clean', night: false, stars: false, traffic: false, bloom: 0.42,
  },
  cartoon: {
    land: 'city', people: 'toy', palette: CARTOON, walls: PAINTED, skyline: ['wallBlue', 'wallTeal', 'brickSand', 'wallPlum', 'wallCoral'], sky: ['#3f9bf2', '#8fd0ff', '#eaf8ff'], clouds: '#ffffff',
    sun: { color: '#fff0cf', power: 2.5, from: [0.62, 0.66, 0.5] }, fill: { sky: '#dcefff', ground: '#ffd9a8' }, haze: { color: '#c7e8ff', near: 90, far: 340 },
    air: { out: { sky: 0.35, fill: 1.25, exposure: 0.88 }, in: { sky: 0.25, fill: 1.9, exposure: 0.88 } }, tone: 'clean', night: false, stars: false, traffic: true, bloom: 0,
  },
  mini: {
    land: 'city', people: 'toy', palette: MINI, walls: PAINTED, skyline: ['concrete', 'render', 'concrete', 'brickSand'], sky: ['#cfe0ff', '#f1e9fb', '#fff3ec'], clouds: '#ffffff',
    sun: { color: '#fff4e6', power: 2.3, from: [0.55, 0.72, 0.42] }, fill: { sky: '#ffffff', ground: '#ffe3d6' }, haze: { color: '#fff1ea', near: 60, far: 260 },
    air: { out: { sky: 0.3, fill: 1.5, exposure: 0.95 }, in: { sky: 0.25, fill: 1.8, exposure: 0.88 } }, tone: 'clean', night: false, stars: false, traffic: true, bloom: 0,
  },
};

type Light = Pick<Look, 'sky' | 'clouds' | 'sun' | 'fill' | 'haze' | 'air' | 'night' | 'stars'>;
const LAMP_BLOOM = 0.34;
const EVENING_SUN = [-0.72, 0.3, 0.6] as const;
/** Beside the temple, low over the hill. */
const SUNSET = [-0.34, 0.3, -0.88] as const;
const MOON = [-0.42, 0.62, -0.66] as const;

/** The same city later in the day. Only light changes, never a wall or a desk. */
const LATER: Readonly<Record<Style, Readonly<Record<'evening' | 'night', Light>>>> = {
  real: {
    evening: {
      sky: ['#1d2a5c', '#7d5b9b', '#ec9279'], clouds: null, sun: { color: '#ff9c78', power: 1.1, from: EVENING_SUN }, fill: { sky: '#8f9be0', ground: '#6b4a5c' }, haze: { color: '#cf8481', near: 60, far: 320 },
      air: { out: { sky: 0.75, fill: 0.75, exposure: 0.8 }, in: { sky: 0.18, fill: 1.7, exposure: 0.9 } }, night: true, stars: false,
    },
    night: {
      sky: ['#050a1c', '#0f1a3a', '#2b3a63'], clouds: null, sun: { color: '#a9c0ff', power: 0.75, from: MOON }, fill: { sky: '#6f86cf', ground: '#3a3550' }, haze: { color: '#1b2748', near: 60, far: 330 },
      air: { out: { sky: 1.1, fill: 1.35, exposure: 1.05 }, in: { sky: 0.2, fill: 1.95, exposure: 0.95 } }, night: true, stars: true,
    },
  },
  story: {
    evening: {
      sky: ['#6a6aa8', '#ee92a0', '#ffc9a0'], clouds: null, sun: { color: '#ffa36b', power: 2.4, from: SUNSET }, fill: { sky: '#e8c6cc', ground: '#b9796a' }, haze: { color: '#efb08f', near: 26, far: 210 },
      air: { out: { sky: 0.3, fill: 1, exposure: 0.86 }, in: { sky: 0.2, fill: 1.7, exposure: 0.88 } }, night: true, stars: false,
    },
    night: {
      sky: ['#141b38', '#2b3a63', '#66709a'], clouds: null, sun: { color: '#c3d0ff', power: 1.05, from: MOON }, fill: { sky: '#93a2d6', ground: '#4f4a6e' }, haze: { color: '#465079', near: 26, far: 220 },
      air: { out: { sky: 0.4, fill: 0.95, exposure: 0.84 }, in: { sky: 0.2, fill: 1.7, exposure: 0.88 } }, night: true, stars: true,
    },
  },
  cartoon: {
    evening: {
      sky: ['#5b57d6', '#ff8aa5', '#ffd694'], clouds: '#ffd9d2', sun: { color: '#ffb27a', power: 1.9, from: EVENING_SUN }, fill: { sky: '#ffd0dc', ground: '#e79a8a' }, haze: { color: '#ffb9a4', near: 80, far: 340 },
      air: { out: { sky: 0.35, fill: 1.1, exposure: 0.86 }, in: { sky: 0.22, fill: 1.8, exposure: 0.88 } }, night: true, stars: false,
    },
    night: {
      sky: ['#161c52', '#2f3b93', '#6f74d6'], clouds: '#6d78c9', sun: { color: '#b9c9ff', power: 1.1, from: MOON }, fill: { sky: '#8fa0ff', ground: '#4d4a8c' }, haze: { color: '#4a55ad', near: 80, far: 340 },
      air: { out: { sky: 0.4, fill: 0.95, exposure: 0.82 }, in: { sky: 0.2, fill: 1.75, exposure: 0.88 } }, night: true, stars: true,
    },
  },
  mini: {
    evening: {
      sky: ['#b7a8ea', '#ffc4b4', '#ffe7c6'], clouds: '#ffe3da', sun: { color: '#ffc79c', power: 1.8, from: EVENING_SUN }, fill: { sky: '#ffe3e6', ground: '#f0b8a8' }, haze: { color: '#ffd5c2', near: 60, far: 270 },
      air: { out: { sky: 0.3, fill: 1.25, exposure: 0.9 }, in: { sky: 0.22, fill: 1.75, exposure: 0.88 } }, night: true, stars: false,
    },
    night: {
      sky: ['#39427c', '#5d68a6', '#9ba0d4'], clouds: '#8e97cc', sun: { color: '#cfd9ff', power: 1, from: MOON }, fill: { sky: '#b3bdf2', ground: '#7a739f' }, haze: { color: '#7f88bf', near: 60, far: 280 },
      air: { out: { sky: 0.35, fill: 1, exposure: 0.8 }, in: { sky: 0.2, fill: 1.65, exposure: 0.88 } }, night: true, stars: true,
    },
  },
};

const lookAt = (style: Style, time: Time): Look => (time === 'day' ? DAYS[style] : { ...DAYS[style], ...LATER[style][time], bloom: Math.max(DAYS[style].bloom, LAMP_BLOOM) });

let current: Style = 'real';
let hour: Time = 'day';
let now: Look = DAYS.real;
/** Chosen once, before anything is built. A new look means a new scene. */
let playful = false;
/** Playful people wave, stretch and yawn more, and the office keeps a second cat. */
export const setMood = (mood: 'calm' | 'playful'): void => { playful = mood === 'playful'; };
export const isPlayful = (): boolean => playful;
/** The calm town by day and at sunset, to go slowly from one to the other. */
export const sunsetOf = (): readonly [Look, Look] => [lookAt('story', 'day'), lookAt('story', 'evening')];
export const wear = (style: Style, time: Time): void => { current = style; hour = time; now = lookAt(style, time); };
/** Names what is worn now, so paints for another look or another hour are kept apart. */
export const worn = (): string => `${current}.${hour}`;
export const look = (): Look => now;
