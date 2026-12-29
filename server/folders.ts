import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

/** A project folder on this machine. Only folder names and git's own bookkeeping are read, never project files. */
export interface FoundFolder {
  path: string;
  /** The main copy this folder belongs to. The same as `path` unless it is an extra working copy. */
  repo: string;
  lastActiveAt: number;
}

const FRESH_FOR = 60_000;

const changed = async (path: string): Promise<number> => (await stat(path).catch(() => null))?.mtimeMs ?? 0;

async function look(path: string): Promise<FoundFolder | null> {
  const git = join(path, '.git');
  const info = await stat(git).catch(() => null);
  if (!info) return null;
  if (info.isDirectory()) return { path, repo: path, lastActiveAt: await changed(join(git, 'logs/HEAD')) || await changed(join(git, 'HEAD')) };
  // An extra working copy has a small file that points into the main copy: <repo>/.git/worktrees/<name>
  const pointer = /^gitdir:\s*(.+)$/m.exec(await readFile(git, 'utf8').catch(() => ''))?.[1]?.trim();
  if (!pointer) return null;
  const inside = resolve(path, pointer);
  const common = dirname(dirname(inside));
  const isCopy = basename(dirname(inside)) === 'worktrees' && basename(common) === '.git';
  return { path, repo: isCopy ? dirname(common) : path, lastActiveAt: await changed(join(inside, 'logs/HEAD')) || await changed(join(inside, 'HEAD')) };
}

async function plain(path: string): Promise<FoundFolder | null> {
  const info = await stat(path).catch(() => null);
  return info?.isDirectory() ? { path, repo: path, lastActiveAt: info.mtimeMs } : null;
}

async function climb(cwd: string): Promise<string> {
  for (let at = cwd; ; at = dirname(at)) {
    const found = await look(at);
    if (found) return found.repo === at ? cwd : found.repo;
    if (dirname(at) === at) return cwd;
  }
}

export class Folders {
  readonly #isHidden: (path: string) => boolean;
  readonly #mains = new Map<string, { at: number; main: Promise<string> }>();
  readonly #kept = new Map<string, { at: number; found: Promise<FoundFolder[]> }>();

  constructor(isHidden: (path: string) => boolean = () => false) { this.#isHidden = isHidden; }

  /** The main copy of the project that `cwd` is in, when `cwd` is inside an extra working copy. Otherwise `cwd` itself. */
  mainOf(cwd: string, now = Date.now()): Promise<string> {
    const kept = this.#mains.get(cwd);
    if (kept && now - kept.at < FRESH_FOR) return kept.main;
    const main = climb(cwd);
    this.#mains.set(cwd, { at: now, main });
    return main;
  }

  /** Git projects directly inside each root, and every single folder that was named, with or without git. */
  find(roots: readonly string[], singles: readonly string[], now = Date.now()): Promise<FoundFolder[]> {
    const key = JSON.stringify([roots, singles]);
    const kept = this.#kept.get(key);
    if (kept && now - kept.at < FRESH_FOR) return kept.found;
    const found = this.#read(roots, singles);
    this.#kept.set(key, { at: now, found });
    return found;
  }

  async #read(roots: readonly string[], singles: readonly string[]): Promise<FoundFolder[]> {
    const inside = await Promise.all(roots.map(async (root) => {
      const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
      return entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => join(root, e.name));
    }));
    const paths = [...new Set([...inside.flat(), ...singles])].filter((path) => !this.#isHidden(path));
    const named = new Set(singles);
    return (await Promise.all(paths.map(async (path) => await look(path) ?? (named.has(path) ? plain(path) : null)))).filter((f) => f !== null);
  }
}
