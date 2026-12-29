/** What OpenCode's own rules cannot promise: which commands really run, and which files an edit or a search really touches. */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** Told to the model when a command was not on the list. */
export const NOT_RUN = 'Dev Factory did not run this, because the owner was not asked about it. Start the line with a program, and do not begin with a redirect, export or declare.';

/**
 * Stands in for the shell. OpenCode asks for some lines and forgets others, such as "> file" (1.18.9), so nothing runs
 * unless exactly these words were allowed, and each yes counts once.
 */
const SHELL = `#!/bin/sh
yes="\${0%/*}/yes"
if [ "$#" -eq 2 ] && [ "$1" = -c ]; then
  for f in "$yes"/*; do
    if [ "$(/bin/cat "$f" 2>/dev/null && printf x)" = "$2x" ] && /bin/rm "$f" 2>/dev/null; then
      exec /usr/bin/env -u OPENCODE_SERVER_PASSWORD -u OPENCODE_SERVER_USERNAME -u OPENCODE_CONFIG_CONTENT /bin/bash -c "$2"
    fi
  done
fi
echo '${NOT_RUN}' >&2
exit 126
`;

export interface Room {
  /** Settings nobody can write to, so OpenCode installs nothing there. */
  settings: string;
  shell: string;
  allow(command: string): void;
  forget(): void;
  remove(): void;
}

/** A private folder for one OpenCode. */
export function makeRoom(): Room {
  const path = mkdtempSync(join(tmpdir(), 'dev-factory-'));
  const [settings, shell, yes] = [join(path, 'settings'), join(path, 'bash'), join(path, 'yes')];
  mkdirSync(join(settings, 'opencode'), { recursive: true });
  chmodSync(join(settings, 'opencode'), 0o500);
  chmodSync(settings, 0o500);
  mkdirSync(yes, { mode: 0o700 });
  writeFileSync(shell, SHELL, { mode: 0o500 });
  return {
    settings, shell,
    allow: (command) => { writeFileSync(join(yes, randomUUID()), command, { mode: 0o600 }); },
    forget: () => { if (existsSync(yes)) for (const name of readdirSync(yes)) rmSync(join(yes, name), { force: true }); },
    remove: () => { if (!existsSync(path)) return; chmodSync(settings, 0o700); rmSync(path, { recursive: true, force: true }); },
  };
}

const ENDS_WITHIN_MS = 2000;
/** Commands that were told to end, and may not have listened yet. */
const ending = new Set<number>();
const endForGood = (group: number): void => { ending.delete(group); try { process.kill(-group, 'SIGKILL'); } catch { /* it listened */ } };
process.on('exit', () => { for (const group of ending) endForGood(group); });

/** Ends the commands a program is still running. Each has a group of its own, so they would live on without it. */
export function endCommandsOf(pid: number, isLast = false): void {
  const { stdout } = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,pgid='], { encoding: 'utf8', timeout: 2000 });
  for (const [child, parent, group] of (stdout ?? '').split('\n').map((l) => l.trim().split(/\s+/).map(Number))) {
    if (parent !== pid || !child || child !== group) continue;
    if (isLast) { endForGood(child); continue; }
    try { process.kill(-child, 'SIGTERM'); } catch { continue; } // it was just done
    ending.add(child);
    setTimeout(endForGood, ENDS_WITHIN_MS, child).unref();
  }
}

/** Holds secrets, or could start something later on. */
export const isTender = (path: string): boolean => /(^|\/)\.(env|git|opencode|claude|vscode|husky)(\.|\/|$)|\.env(\.|$)|opencode\.json|\.mcp\.json$/i.test(path);

/** Where a path really leads, through links and for files that do not exist yet. Null when nobody can say. */
function realPlace(path: string): string | null {
  for (let [at, rest] = [path, '']; ; [at, rest] = [dirname(at), join(at.slice(dirname(at).length), rest)]) {
    try { lstatSync(at); } catch { if (dirname(at) === at) return null; continue; }
    try { return join(realpathSync(at), rest); } catch { return null; } // a link to nowhere
  }
}

/** Inside this folder, and neither a secret nor something that starts things. */
export function isFree(cwd: string, path: string): boolean {
  // The way back out of a link leads somewhere else than the words say.
  if (path.split('/').includes('..')) return false;
  const root = realPlace(cwd);
  const asked = resolve(cwd, path);
  const real = realPlace(asked);
  if (!root || !real) return false;
  const inside = (from: string, to: string): boolean => { const way = relative(from, to); return way !== '..' && !way.startsWith('../') && !isAbsolute(way) && !isTender(way); };
  return inside(root, real) && (inside(resolve(cwd), asked) || inside(root, asked));
}

type Input = Record<string, unknown>;
/** The tool that changes several files at once. */
export const PATCH = 'apply_patch';
const HEADER = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/;
const MARK = /^\*\*\* (?:Begin Patch|End Patch|End of File)$/;

/** Every file a patch names, also the ones it moves things to. Null when a line is not understood. */
function filesOfPatch(patch: string): string[] | null {
  const files: string[] = [];
  for (const line of patch.split(/\r?\n/).map((l) => l.trim())) {
    const file = HEADER.exec(line)?.[1]?.trim();
    if (file) files.push(file);
    else if ((line.startsWith('***') && !MARK.test(line)) || /\*\*\*\s*move to/i.test(line)) return null;
  }
  return files.length ? files : null;
}

/** Whether an edit stays with the ordinary files of this folder. */
export function isFreeEdit(cwd: string, tool: string, input: Input): boolean {
  // By its tool and not by its fields, because fields a tool does not know are ignored by it.
  const named = input[tool === PATCH ? 'patchText' : 'filePath'];
  const files = typeof named !== 'string' ? null : tool === PATCH ? filesOfPatch(named) : ['edit', 'write', 'multiedit'].includes(tool) ? [named] : null;
  return files !== null && files.every((f) => isFree(cwd, f));
}

const ORDINARY = new Set('astro c cc cjs cpp cs css csv dart go h hpp html java js json jsx kt less lua md mdx mjs mts php proto py rb rs rst sass scala scss sh sql svelte svg swift tex toml ts tsx txt vue xml yaml yml'.split(' '));

const MOST_LOOKED_AT = 20_000;
const isSecret = (name: string): boolean => /\.env(\.|$)/i.test(name);

/** Whether a secrets file lies in here. Also yes when the folder is too big to say. */
function mayHoldSecrets(folder: string): boolean {
  let seen = 0;
  for (const folders = [folder]; folders.length;) {
    const at = folders.pop()!;
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (++seen > MOST_LOOKED_AT || (!entry.isDirectory() && isSecret(entry.name))) return true;
      if (entry.isDirectory() && entry.name !== '.git') folders.push(join(at, entry.name));
    }
  }
  return false;
}

/** A search looks into hidden files too, so it is only free with ordinary kinds of files, and where no secrets file lies around, such as .env.json. */
export function isFreeSearch(cwd: string, input: Input): boolean {
  const kinds = typeof input.include === 'string' ? /^(?:\*\*\/)?\*\.(?:(\w+)|\{(\w+(?:,\w+)*)\})$/.exec(input.include) : null;
  const wanted = (kinds?.[1] ?? kinds?.[2])?.split(',').map((k) => k.toLowerCase());
  if (!wanted?.every((k) => ORDINARY.has(k)) || !['undefined', 'string'].includes(typeof input.path)) return false;
  const place = typeof input.path === 'string' ? input.path : '.';
  try {
    // One file named here is searched whatever its kind.
    if (!isFree(cwd, place) || !statSync(resolve(cwd, place)).isDirectory()) return false;
    return !mayHoldSecrets(resolve(cwd, place));
  } catch { return false; }
}
