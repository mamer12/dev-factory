import type { Agent, Department, Snapshot } from '../../shared/types.ts';

export type Hit =
  | { kind: 'project'; id: string; department: Department }
  | { kind: 'person'; id: string; agent: Agent; department: Department };

const URGENCY: Record<Agent['state'], number> = { needs_you: 0, working: 1, waiting_helper: 2, quiet: 3, finished: 4 };
const MOST = 40;

const plain = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** 0 = starts with it, 1 = a word starts with it, 2 = contains it, null = no match. */
function rank(text: string, query: string): number | null {
  const at = plain(text).indexOf(query);
  if (at < 0) return null;
  return at === 0 ? 0 : new RegExp(`[^\\p{L}\\p{N}]${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(plain(text)) ? 1 : 2;
}

/** Every typed word has to match something about the project or person. */
function score(names: readonly string[], words: readonly string[]): number | null {
  let total = 0;
  for (const word of words) {
    const ranks = names.map((name, i) => { const r = rank(name, word); return r === null ? null : r + i * 3; }).filter((r) => r !== null);
    if (ranks.length === 0) return null;
    total += Math.min(...ranks);
  }
  return total;
}

/** With nothing typed: who needs you first, then projects by last use. */
export function find(snapshot: Snapshot, typed: string): Hit[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  const people = snapshot.departments.flatMap((department) => department.agents.map((agent) => ({ kind: 'person' as const, id: agent.id, agent, department })));
  const projects = snapshot.departments.map((department) => ({ kind: 'project' as const, id: department.id, department }));
  if (words.length === 0) return [...people.filter((p) => p.agent.state === 'needs_you'), ...projects].slice(0, MOST);
  const scored = [
    ...projects.map((hit) => ({ hit, order: 0, score: score([hit.department.name, hit.department.group, hit.department.folderName].filter(Boolean), words) })),
    ...people.map((hit) => ({ hit, order: 1 + URGENCY[hit.agent.state], score: score([hit.agent.name, hit.agent.role, hit.department.name, hit.agent.model, hit.agent.doing], words) })),
  ];
  return scored.filter((s): s is typeof s & { score: number } => s.score !== null)
    .sort((a, b) => a.score - b.score || a.order - b.order || b.hit.department.lastActiveAt - a.hit.department.lastActiveAt)
    .slice(0, MOST).map((s) => s.hit);
}

const RECENT = 14 * 24 * 3_600_000;

/** Offices worth standing in the 3D view: people inside, used lately, or the one you picked. */
export function standing(departments: readonly Department[], picked: string | null, now = Date.now()): Department[] {
  return departments.filter((d) => d.agents.length > 0 || d.id === picked || now - d.lastActiveAt < RECENT);
}
