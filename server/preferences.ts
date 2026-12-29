import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { MOST_PACKS, PACKS } from '../shared/packs.ts';
import { TOOL_IDS } from '../shared/tools.ts';
import { folderOf, nameInFull, type OfficeConfig, parseConfig, placeFor, tidyName } from './config.ts';
import { homeFolder, writePrivate } from './keep.ts';

/** Evening used to be a look of its own. Now every look has a morning, an evening and a night. */
const renewed = (raw: unknown): unknown => (typeof raw === 'object' && raw !== null && 'look' in raw && raw.look === 'evening' ? { ...raw, look: 'real', time: 'evening' } : raw);

const World = z.preprocess(renewed, z.strictObject({
  look: z.enum(['real', 'story', 'cartoon', 'mini']),
  time: z.enum(['clock', 'day', 'evening', 'night']).default('clock'),
  layout: z.enum(['street', 'towers']),
  view: z.enum(['walk', 'follow', 'above']),
  mood: z.enum(['calm', 'playful']),
}));
const packIds = PACKS.map((p) => p.id) as [string, ...string[]];
const Tools = z.array(z.enum(TOOL_IDS)).max(TOOL_IDS.length);
const You = {
  callMe: z.string().trim().max(30),
  packs: z.array(z.enum(packIds)).max(MOST_PACKS),
  tools: Tools.default([...TOOL_IDS]),
  world: World,
};

const Preferences = z.strictObject({
  schemaVersion: z.literal(1),
  /** null until the first setup is finished or skipped. */
  setupAt: z.iso.datetime().nullable(),
  ...You,
  office: z.unknown().transform((raw) => parseConfig(raw)),
});
export type Preferences = z.infer<typeof Preferences>;

/** As many folders as one search can find. */
const MOST_PLACED = 4000;

/** What the setup screens may change. Folders can only be ones the search has found. */
export const SetupAnswers = z.strictObject({
  ...You,
  tools: Tools,
  spaces: z.array(z.strictObject({ id: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/), name: z.string().trim().min(1).max(30) })).min(1).max(4)
    .refine((all) => new Set(all.map((s) => s.id)).size === all.length, 'Two spaces have the same id.'),
  /** Only the folders whose place changed. null = leave it out of the office. */
  placed: z.array(z.strictObject({ path: z.string().min(1).max(1000), space: z.string().max(31).nullable() })).max(MOST_PLACED),
});
export type SetupAnswers = z.infer<typeof SetupAnswers>;

export const emptyOffice = (): OfficeConfig => parseConfig({ spaces: [{ id: 'main', name: 'My office', look: 'tower' }] });

export const freshPreferences = (office: OfficeConfig): Preferences => ({
  schemaVersion: 1, setupAt: null, callMe: '', packs: [], tools: [...TOOL_IDS], world: { look: 'real', time: 'clock', layout: 'street', view: 'above', mood: 'calm' }, office,
});

export class PreferencesFile {
  readonly #path: string;
  constructor(path = join(homeFolder(), 'preferences.json')) { this.#path = path; }

  /** null when nothing was saved yet. A damaged file is an error: silently starting over would lose someone's office. */
  read(): Preferences | null {
    if (!existsSync(this.#path)) return null;
    try {
      const raw = JSON.parse(readFileSync(this.#path, 'utf8')) as { schemaVersion?: unknown };
      if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > 1) throw new Error('It was saved by a newer version of this app.');
      return Preferences.parse(raw);
    } catch (error) {
      const why = error instanceof z.ZodError ? z.prettifyError(error) : error instanceof Error ? error.message : String(error);
      throw new Error(`Could not read ${this.#path}:\n${why}\nThe version before it is in ${basename(this.#path)}.before`);
    }
  }

  write(next: Preferences): void { writePrivate(this.#path, next); }
}

type Space = OfficeConfig['spaces'][number];

/** Spaces as the person wants them. A space that goes away leaves its projects to the first one. */
function arrange(office: OfficeConfig, wanted: SetupAnswers['spaces']): Space[] {
  const gone = office.spaces.filter((s) => !wanted.some((w) => w.id === s.id));
  return wanted.map(({ id, name }, i): Space => {
    const before = office.spaces.find((s) => s.id === id) ?? { id, name, look: i === 0 ? 'tower' : 'courtyard', departments: [], everythingElseIn: [] };
    const inherited = i === 0 ? gone : [];
    return {
      ...before, name,
      departments: [...before.departments, ...inherited.flatMap((s) => s.departments)],
      everythingElseIn: [...before.everythingElseIn, ...inherited.flatMap((s) => s.everythingElseIn)],
    };
  });
}

/** Moves one folder. Its own entry is taken out everywhere first, so it is never listed twice. */
export function place(office: OfficeConfig, path: string, space: string | null, called?: string): OfficeConfig {
  const was = placeFor(office, path);
  const spaces = office.spaces.map((s): Space => ({
    ...s, departments: s.departments.map((d) => ({ ...d, folders: d.folders.filter((f) => folderOf(f) !== path) })).filter((d) => d.folders.length > 0),
  }));
  const hide = office.hide.filter((h) => folderOf(h) !== path);
  if (space === null) return { ...office, spaces, hide: [...hide, nameInFull(path)] };
  const name = (called ?? was?.name ?? tidyName(basename(path))).slice(0, 40);
  return { ...office, hide, spaces: spaces.map((s) => (s.id === space ? { ...s, departments: [...s.departments, { name, kind: was?.kind ?? 'desk', folders: [nameInFull(path)] }] } : s)) };
}

export function applySetup(before: Preferences, answers: SetupAnswers, now = new Date()): Preferences {
  const { spaces, placed, ...you } = answers;
  const start: OfficeConfig = { ...before.office, spaces: arrange(before.office, spaces) };
  const known = new Set(spaces.map((s) => s.id));
  const office = placed.filter((p) => p.space === null || known.has(p.space)).reduce((o, p) => place(o, p.path, p.space), start);
  return { ...before, ...you, setupAt: now.toISOString(), office: parseConfig(office) };
}
