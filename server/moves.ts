import type { Office } from './office.ts';

export interface Spot { space: string; projectId: string }
export interface Move { from: Spot; to: Spot; /** The agents of the project, earlier runs too, for whoever keeps something per agent. */ people?: readonly string[] }
type Layout = readonly (Spot & { path: string })[];

/** Which projects went somewhere else as a whole. One that was split up or hidden stays put, so nothing is ever mixed by a guess. */
export function movesBetween(before: Layout, after: Layout): Move[] {
  const now = new Map(after.map((a) => [a.path, a]));
  const key = (s: Spot): string => `${s.space}\n${s.projectId}`;
  const stillUsed = new Set(after.map(key));
  const projects = new Map<string, Layout>();
  for (const b of before) projects.set(key(b), [...(projects.get(key(b)) ?? []), b]);
  return [...projects.values()].flatMap((folders) => {
    const from = folders[0]!;
    const places = folders.map((f) => now.get(f.path));
    const to = places[0];
    if (!to || stillUsed.has(key(from)) || places.some((p) => !p || key(p) !== key(to))) return [];
    return [{ from: { space: from.space, projectId: from.projectId }, to: { space: to.space, projectId: to.projectId } }];
  });
}

/** Does a change of the setup, then tells everyone who keeps things per project where it is now. */
export async function moveAlong(office: Pick<Office, 'snapshot' | 'layout' | 'target'>, spaces: readonly string[], change: () => void, followers: readonly { follow(moves: readonly Move[]): void | Promise<void> }[]): Promise<void> {
  const seen = await Promise.all(spaces.map((s) => office.snapshot(s))); // a space nobody has looked at yet is not known
  const before = await office.layout();
  const people = new Map(seen.flatMap((s) => (s ? s.departments.map((d) => {
    const ids = [...d.agents.map((a) => a.id), ...s.parcels.filter((p) => p.departmentId === d.id).map((p) => p.agentId)];
    return [`${s.space}\n${d.id}`, [...new Set(ids.flatMap((id) => [id, ...(office.target(s.space, id)?.otherRuns ?? [])]))]] as const;
  }) : [])));
  change();
  const moves = movesBetween(before, await office.layout()).map((m) => ({ ...m, people: people.get(`${m.from.space}\n${m.from.projectId}`) ?? [] }));
  if (!moves.length) return;
  // The move itself is saved already, so one that cannot follow must not keep the others from it.
  for (const f of followers) { try { await f.follow(moves); } catch (error) { console.error('[moves]', error); } }
}
