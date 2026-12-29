import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { z } from 'zod';

const Department = z.strictObject({
  name: z.string().min(1).max(40),
  kind: z.string().max(20).default('desk'),
  folders: z.array(z.string().min(1)).min(1),
});

const Space = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
  name: z.string().min(1).max(30),
  look: z.enum(['tower', 'courtyard']),
  departments: z.array(Department).default([]),
  everythingElseIn: z.array(z.string()).default([]),
});

const Config = z.strictObject({
  port: z.number().int().min(1024).max(65535).default(4880),
  showDays: z.number().min(1).max(90).default(7),
  peoplePerDepartment: z.number().int().min(1).max(12).default(6),
  spaces: z.array(Space).min(1),
  /** Folders that are never looked at or shown. */
  hide: z.array(z.string()).default([]),
  memberRoles: z.array(z.string()).default([]),
  statusFolders: z.array(z.string()).default(['~/.local/share/diwan/status']),
  people: z.record(z.string(), z.strictObject({ name: z.string().max(24), role: z.string().max(60).optional() })).default({}),
});

export type OfficeConfig = z.infer<typeof Config>;
export interface Place { spaceId: string; departmentId: string; name: string; kind: string }

export const expand = (path: string): string => (path.startsWith('~') ? homedir() + path.slice(1) : path);

export function parseConfig(raw: unknown): OfficeConfig {
  const result = Config.safeParse(raw);
  if (!result.success) throw new Error(`offices.json has a mistake:\n${z.prettifyError(result.error)}`);
  const ids = result.data.spaces.map((s) => s.id);
  if (new Set(ids).size !== ids.length) throw new Error('offices.json has two spaces with the same id.');
  return result.data;
}

export function loadConfig(path: string): OfficeConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return parseConfig(raw);
}

/** `*` stands for part of one folder name. `\*` and `\\` are the characters themselves, because real folders can have them. */
const PIECES = /\\([*\\])|(\*)|([^*\\]+|\\)/g;

/** Writes a real folder so that it can never be read as a pattern. */
export const nameInFull = (path: string): string => path.replace(/[*\\]/g, '\\$&');

/** The one folder an entry names, or null when the entry is a pattern. */
export function folderOf(entry: string): string | null {
  const pieces = [...entry.matchAll(PIECES)];
  if (pieces.some((p) => p[2])) return null;
  return expand(pieces.map((p) => p[1] ?? p[3]).join('')).replace(/(?<=.)\/+$/, '');
}

/** An entry also covers everything inside the folder it matches. */
function covers(entry: string, path: string): boolean {
  const source = [...expand(entry).replace(/\/+$/, '').matchAll(PIECES)].map((p) => (p[2] ? '[^/]*' : (p[1] ?? p[3])!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
  return new RegExp(`^${source}(?:/|$)`).test(path);
}

export const isHidden = (config: OfficeConfig, path: string): boolean => config.hide.some((pattern) => covers(pattern, path));

/** Where to look for a space's projects: whole folders of projects, and single project folders. */
export function searchIn(config: OfficeConfig, spaceId: string): { roots: string[]; singles: string[] } {
  const space = config.spaces.find((s) => s.id === spaceId);
  return {
    roots: (space?.everythingElseIn ?? []).map(expand),
    singles: (space?.departments ?? []).flatMap((d) => d.folders).map(folderOf).filter((f) => f !== null),
  };
}

/** The id of a project comes from its name. */
export const slug = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'room';
export const tidyName = (folder: string): string => {
  const words = folder.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : folder;
};

const depth = (folder: string): number => expand(folder).replace(/\/+$/, '').split('/').length;

/** Which space and department a folder belongs to, or null when nobody has claimed it. The closest claim wins. */
export function placeFor(config: OfficeConfig, cwd: string): Place | null {
  const named = config.spaces.flatMap((space) => space.departments.flatMap((d) => d.folders.filter((f) => covers(f, cwd)).map((f) => ({
    place: { spaceId: space.id, departmentId: slug(d.name), name: d.name, kind: d.kind }, depth: depth(f),
    order: folderOf(f) === null ? 1 : 0, // at the same depth, a folder named in full beats a pattern, and both beat a whole folder of projects
  }))));
  const rest = config.spaces.flatMap((space) => space.everythingElseIn.flatMap((root) => {
    const base = expand(root).replace(/\/+$/, '');
    if (!cwd.startsWith(`${base}/`)) return [];
    const folder = basename(cwd.slice(base.length + 1).split('/')[0]!);
    return [{ place: { spaceId: space.id, departmentId: slug(folder), name: tidyName(folder), kind: 'desk' }, depth: depth(base) + 1, order: 2 }];
  }));
  return [...named, ...rest].toSorted((a, b) => b.depth - a.depth || a.order - b.order)[0]?.place ?? null;
}
