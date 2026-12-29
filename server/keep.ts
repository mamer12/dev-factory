import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ZodType } from 'zod';

/** Everything personal lives outside the code, so a fresh copy of the app starts empty and an update never touches it. */
export const homeFolder = (): string => process.env.DEV_FACTORY_HOME ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'dev-factory');

/** Writes a private file in one step and keeps the version before it. */
export function writePrivate(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  if (existsSync(path)) copyFileSync(path, `${path}.before`);
  writeFileSync(`${path}.new`, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${path}.new`, path);
}

/** One private file per space, so what belongs to one space never ends up in the file of another. */
export class SpaceFile<V> {
  readonly #kind: string;
  readonly #schema: ZodType<V>;
  readonly #empty: V;
  readonly #folder: string;
  readonly #kept = new Map<string, { stamp: string; value: V }>();

  constructor(kind: string, schema: ZodType<V>, empty: V, folder = homeFolder()) {
    this.#kind = kind;
    this.#schema = schema;
    this.#empty = empty;
    this.#folder = folder;
  }

  #path(space: string): string { return join(this.#folder, `${this.#kind}.${space}.json`); }

  /** Changes whenever the file does. Every write makes a new file, so two in the same moment differ as well. */
  #stamp(space: string): string {
    const at = statSync(this.#path(space), { throwIfNoEntry: false });
    return at ? `${at.ino}.${at.mtimeMs}.${at.size}` : '';
  }

  /** The app can be open twice, so what is kept in memory only counts while the file is still the same one. */
  read(space: string): V {
    const stamp = this.#stamp(space);
    const known = this.#kept.get(space);
    if (known?.stamp === stamp) return known.value;
    const path = this.#path(space);
    let value = this.#empty;
    try {
      if (existsSync(path)) value = this.#schema.parse(JSON.parse(readFileSync(path, 'utf8')));
    } catch (error) {
      // The office opens without it. The old file is set aside, never overwritten.
      console.error(`[${this.#kind}] Could not read ${path}, so it starts empty.`, error);
      try { renameSync(path, `${path}.${Date.now()}.damaged`); } catch (again) { console.error(`[${this.#kind}] It could not be set aside either.`, again); }
    }
    this.#kept.set(space, { stamp, value }); // from before reading: if it changed meanwhile, it is read again
    return value;
  }

  write(space: string, value: V): void {
    writePrivate(this.#path(space), value);
    this.#kept.set(space, { stamp: this.#stamp(space), value });
  }
}
