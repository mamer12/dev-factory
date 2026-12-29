import type { House, Storey } from './plan.ts';
import type { MaterialName } from './textures.ts';

export interface Theme { wall: MaterialName; cloth: MaterialName; second: MaterialName; art: readonly string[] }
/** Every floor has its own colours, so you know where you are without reading. */
const THEMES: readonly Theme[] = [
  { wall: 'wallTeal', cloth: 'clothCoral', second: 'clothSun', art: ['#f7efdf', '#e2725b', '#1f5f5b', '#e9b44c'] },
  { wall: 'wallCoral', cloth: 'clothTeal', second: 'clothBlue', art: ['#fdf3e3', '#2b8f86', '#7b3f73', '#e9b44c'] },
  { wall: 'wallSun', cloth: 'clothBlue', second: 'clothCoral', art: ['#fbf5ea', '#e2725b', '#2f5fb3', '#2b8f86'] },
  { wall: 'wallBlue', cloth: 'clothSun', second: 'clothCoral', art: ['#f9f1e2', '#e9b44c', '#27427a', '#e2725b'] },
  { wall: 'wallLeaf', cloth: 'clothPlum', second: 'clothSun', art: ['#f8f2e4', '#e9b44c', '#3f5f2a', '#8f5a88'] },
  { wall: 'wallPlum', cloth: 'clothLeaf', second: 'clothSun', art: ['#faf2e6', '#e9b44c', '#5a2f54', '#e2725b'] },
];

export const themeOf = (h: House, floor: number): Theme => THEMES[(h.index + floor) % THEMES.length]!;
export const floorOf = (storey: Storey, floor: number): MaterialName => (storey.kind === 'lobby' ? 'paving' : floor % 3 === 2 ? 'carpet' : 'floorWood');
