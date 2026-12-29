import type { Department } from '../../shared/types.ts';

/** Projects of one group next to each other, in the order the groups first appear. Those without a group come last. */
export function byGroup(departments: readonly Department[]): { group: string; departments: Department[] }[] {
  const names = [...new Set(departments.map((d) => d.group))].toSorted((a, b) => Number(!a) - Number(!b));
  return names.map((group) => ({ group, departments: departments.filter((d) => d.group === group) }));
}
