import type { ToolId } from '../../shared/tools.ts';
import type { Department, Found, FoundProject, Snapshot } from '../../shared/types.ts';

/** null = left out, undefined = nobody has decided yet. */
export type Place = string | null | undefined;
export interface Wing { id: string; name: string }
export interface Draft { callMe: string; packs: readonly string[]; tools: readonly ToolId[]; spaces: readonly Wing[]; places: ReadonlyMap<string, Place> }

/** What a fresh search found, together with the folders that were typed in before it. */
export function joined(before: Found | null, fresh: Found): Found {
  const known = new Set(fresh.projects.map((p) => p.path));
  return { tools: fresh.tools, projects: [...(before?.projects ?? []).filter((p) => !known.has(p.path)), ...fresh.projects] };
}

export const placeOf = (p: FoundProject): Place => (p.hidden ? null : p.space ?? undefined);

/** One space or two. The ones that `existed` come back with their own ids, so nobody has to sort everything again. */
export function wings(count: 1 | 2, now: readonly Wing[], existed: readonly Wing[] = now): Wing[] {
  if (count === 1) return now.slice(0, 1).map((w) => (w.name === 'Work' ? existed.find((e) => e.id === w.id) ?? w : w));
  if (now.length >= 2) return [...now];
  const first = now[0]!;
  if (existed.length >= 2) return existed.map((w) => (w.id === first.id ? first : w));
  return [{ id: first.id, name: first.name === 'My office' ? 'Work' : first.name }, { id: first.id === 'personal' ? 'second' : 'personal', name: 'Personal' }];
}

/** Where a project ends up: what was chosen, or where it already is. With one space, everything found belongs to it. */
export function settled(p: FoundProject, { places, spaces }: Pick<Draft, 'places' | 'spaces'>): Place {
  const chosen = places.has(p.path) ? places.get(p.path) : placeOf(p);
  if (chosen === null) return null;
  if (spaces.length === 1) return spaces[0]!.id;
  return spaces.some((s) => s.id === chosen) ? chosen : undefined;
}

/** Only real changes are sent. A folder nobody decided about stays out of sight, and stays findable. */
export function changes(projects: readonly FoundProject[], draft: Pick<Draft, 'places' | 'spaces'>): { path: string; space: string | null }[] {
  return projects.flatMap((p) => {
    const to = settled(p, draft);
    return to === undefined || to === placeOf(p) ? [] : [{ path: p.path, space: to }];
  });
}

const EMPTY: Omit<Department, 'id' | 'name'> = { folderName: '', group: '', kind: 'desk', agents: [], resting: 0, lastActiveAt: 0 };

/** The city these answers would build. Nobody works in it yet, so it cannot be mistaken for the real one. */
export function preview(projects: readonly FoundProject[], draft: Pick<Draft, 'places' | 'spaces'>): { snapshot: Snapshot; spaces: readonly Wing[] } {
  const first = draft.spaces[0]!;
  const placed = projects.filter((p) => settled(p, draft) ?? false);
  const departments = placed.map((p): Department => ({ ...EMPTY, id: p.path, name: p.name, lastActiveAt: p.lastActiveAt }));
  return {
    spaces: draft.spaces,
    snapshot: { space: first.id, spaceName: first.name, departments: departments.length ? departments : [{ ...EMPTY, id: 'first', name: first.name || 'My office' }], handovers: [], parcels: [], machine: { load: 0, cores: 1 }, unsorted: 0 },
  };
}

export function grouped(projects: readonly FoundProject[]): { group: string; projects: FoundProject[] }[] {
  const names = [...new Set(projects.map((p) => p.group))];
  return names.map((group) => ({ group, projects: projects.filter((p) => p.group === group) })).toSorted((a, b) => b.projects.length - a.projects.length);
}
