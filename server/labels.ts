import { z } from 'zod';
import { SpaceFile } from './keep.ts';
import type { Move } from './moves.ts';

export const LONGEST_PROJECT = 40;
export const LONGEST_PERSON = 24;
const id = z.string().min(1).max(200);

const Labels = z.strictObject({
  schemaVersion: z.literal(1),
  /** An empty text means: as it was. */
  projects: z.record(id, z.strictObject({ name: z.string().max(LONGEST_PROJECT), group: z.string().max(LONGEST_PROJECT) })),
  people: z.record(id, z.string().max(LONGEST_PERSON)),
});
export type Labels = z.infer<typeof Labels>;
export const NO_LABELS: Labels = { schemaVersion: 1, projects: {}, people: {} };

/** A folder can be called "constructor", so only real entries count. */
export const entry = <V>(all: Readonly<Record<string, V>>, key: string): V | undefined => (Object.hasOwn(all, key) ? all[key] : undefined);

/** The names people give to projects and agents themselves. Folders and sessions keep their real names. */
export class LabelBook {
  readonly #file: SpaceFile<Labels>;
  constructor(folder?: string) { this.#file = new SpaceFile('names', Labels, NO_LABELS, folder); }

  of(space: string): Labels { return this.#file.read(space); }

  project(space: string, projectId: string, name: string, group: string): void {
    const now = this.of(space);
    const { [projectId]: _, ...others } = now.projects;
    this.#file.write(space, { ...now, projects: name || group ? { ...others, [projectId]: { name, group } } : others });
  }

  /** All runs of one job share one name, so an older name cannot come back when the newest is cleared. */
  person(space: string, runs: readonly [string, ...string[]], name: string): void {
    const now = this.of(space);
    const others = Object.fromEntries(Object.entries(now.people).filter(([id]) => !runs.includes(id)));
    this.#file.write(space, { ...now, people: name ? { ...others, [runs[0]]: name } : others });
  }

  /** The names you gave go along when a project moves. */
  follow(moves: readonly Move[]): void {
    for (const { from, to, people = [] } of moves) {
      const gone = new Set(people);
      const old = this.of(from.space);
      const { [from.projectId]: _, ...projects } = old.projects;
      const label = entry(old.projects, from.projectId);
      const split = (isGoing: boolean): Record<string, string> => Object.fromEntries(Object.entries(old.people).filter(([id]) => gone.has(id) === isGoing));
      if (!label && !Object.keys(split(true)).length) continue;
      this.#file.write(from.space, { ...old, projects, people: split(false) });
      const now = this.of(to.space);
      this.#file.write(to.space, { ...now, projects: label ? { ...now.projects, [to.projectId]: label } : now.projects, people: { ...now.people, ...split(true) } });
    }
  }
}
