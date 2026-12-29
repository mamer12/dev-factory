import type { Skill } from '../../shared/types.ts';

const MOST_SHOWN = 60;

/** Best match first: the start of the name, then the name, then what it does. */
export function findSkills(all: readonly Skill[], typed: string): Skill[] {
  const word = typed.toLowerCase();
  const rank = ({ name, about }: Skill): number => { const n = name.toLowerCase(); return n.startsWith(word) || n.split(':').at(-1)!.startsWith(word) ? 0 : n.includes(word) ? 1 : about.toLowerCase().includes(word) ? 2 : 3; };
  return all.map((skill) => ({ skill, r: rank(skill) })).filter(({ r }) => r < 3).toSorted((a, b) => a.r - b.r || a.skill.name.localeCompare(b.skill.name)).slice(0, MOST_SHOWN).map(({ skill }) => skill);
}
