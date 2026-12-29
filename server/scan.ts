import { readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import type { Found, FoundProject, FoundTool } from '../shared/types.ts';
import { canReadRecords } from './adapter/tool-records.ts';
import type { ProjectRecord } from './adapter/types.ts';
import { folderOf, isHidden, type OfficeConfig, placeFor, tidyName } from './config.ts';
import type { Folders } from './folders.ts';

/** Tools are data: names and folders change often. Only whether the folder exists is checked, nothing inside is opened. */
const TOOLS: readonly { id: string; name: string; folders: readonly string[]; shown: boolean }[] = [
  { id: 'claude-code', name: 'Claude Code', folders: ['.claude'], shown: true },
  { id: 'codex', name: 'Codex', folders: ['.codex'], shown: true },
  { id: 'opencode', name: 'OpenCode', folders: ['.local/share/opencode', '.config/opencode'], shown: true },
  { id: 'antigravity', name: 'Antigravity', folders: ['.gemini/antigravity'], shown: false },
  { id: 'gemini', name: 'Gemini CLI', folders: ['.gemini/tmp'], shown: false },
  { id: 'qwen', name: 'Qwen Code', folders: ['.qwen'], shown: false },
  { id: 'cursor', name: 'Cursor', folders: ['.cursor'], shown: false },
  { id: 'copilot', name: 'Copilot CLI', folders: ['.copilot'], shown: false },
  { id: 'ollama', name: 'Ollama', folders: ['.ollama'], shown: false },
];
/** Deep enough for ~/Documents/Development/work/<project>. */
const DEPTH = 4;
const MOST_FOLDERS = 4000;
const SKIP = new Set(['node_modules', 'Library', 'Applications', 'snap', 'go', 'miniconda3', 'anaconda3', 'venv', 'vendor', 'Trash', 'Downloads', 'Pictures', 'Music', 'Videos', 'Movies']);

const isFolder = async (path: string): Promise<boolean> => (await stat(path).catch(() => null))?.isDirectory() ?? false;

export async function findTools(home = homedir()): Promise<FoundTool[]> {
  const seen = await Promise.all(TOOLS.map(async ({ id, name, folders, shown }) => ({
    id, name, shown, here: (await Promise.all(folders.map((f) => isFolder(join(home, f))))).some(Boolean),
  })));
  const isShut = (id: string): boolean => id !== 'claude-code' && !canReadRecords();
  return seen.filter((t) => t.here).map(({ id, name, shown }) => (shown && isShut(id) ? { id, name, shown: false, needsNode: true } : { id, name, shown }));
}

/** Folders with git inside, found by name only. A project is never searched for more projects. */
async function gitFolders(home: string, hidden: (path: string) => boolean): Promise<string[]> {
  const found: string[] = [];
  let level = [home];
  let seen = 0;
  for (let depth = 0; depth < DEPTH && level.length > 0 && seen < MOST_FOLDERS; depth++) {
    const next = await Promise.all(level.map(async (at) => {
      const entries = await readdir(at, { withFileTypes: true }).catch(() => []);
      if (at !== home && entries.some((e) => e.name === '.git')) { found.push(at); return []; }
      return entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)).map((e) => join(at, e.name)).filter((path) => !hidden(path));
    }));
    level = next.flat().slice(0, MOST_FOLDERS - seen);
    seen += level.length;
  }
  // The last level was listed but not opened yet.
  const last = await Promise.all(level.map(async (at) => ((await stat(join(at, '.git')).catch(() => null)) ? at : null)));
  return [...found, ...last.filter((p) => p !== null)];
}

const inside = (home: string, path: string): boolean => path.startsWith(home + sep);
/** Hidden folders hold an app's own files, not somebody's work. */
export const isOwnWork = (home: string, path: string): boolean => inside(home, path) && !relative(home, path).split(sep).some((part) => part.startsWith('.'));

/** The folder behind a name, when it is somebody's own work. A link cannot lead out of the home folder. */
export async function ownFolder(home: string, path: string): Promise<string | null> {
  const [top, real] = await Promise.all([home, path].map((p) => realpath(p).catch(() => null)));
  return top && real && isOwnWork(top, real) && await isFolder(real) ? real : null;
}

/** Folders left out one by one. They can be brought back, so they are listed by name, but never looked into. */
function leftOut(office: OfficeConfig, home: string): string[] {
  const single = office.hide.flatMap((entry) => { const path = folderOf(entry); return path && isOwnWork(home, path) ? [{ entry, path }] : []; });
  return single.filter(({ entry, path }) => !isHidden({ ...office, hide: office.hide.filter((h) => h !== entry) }, path)).map(({ path }) => path);
}

export function asProject(office: OfficeConfig, home: string, path: string, lastActiveAt: number, sessions: number): FoundProject {
  const now = placeFor(office, path);
  const hidden = isHidden(office, path);
  return {
    path, name: now?.name ?? tidyName(basename(path)), group: relative(home, dirname(path)).split(sep).join(' / ') || 'Home', lastActiveAt, sessions,
    space: hidden ? null : now?.spaceId ?? null, hidden,
  };
}

export async function scan(office: OfficeConfig, worked: readonly ProjectRecord[], folders: Folders, home = homedir()): Promise<Found> {
  const sessions = new Map<string, { count: number; at: number }>();
  const hidden = (path: string): boolean => isHidden(office, path);
  for (const { cwd, sessionCount, lastActiveAt } of worked) {
    if (hidden(cwd)) continue;
    const main = await folders.mainOf(cwd);
    const before = sessions.get(main) ?? { count: 0, at: 0 };
    sessions.set(main, { count: before.count + sessionCount, at: Math.max(before.at, lastActiveAt) });
  }
  const git = await folders.find([], await gitFolders(home, hidden));
  const paths = new Map(git.map((g) => [g.repo, g.lastActiveAt]));
  for (const [path, { at }] of sessions) {
    if (isOwnWork(home, path) && !hidden(path) && await ownFolder(home, path)) paths.set(path, Math.max(paths.get(path) ?? 0, at));
  }
  // A new project has no git and no agents yet, and can still be moved or left out.
  for (const path of office.spaces.flatMap((s) => s.departments.flatMap((d) => d.folders)).map(folderOf)) {
    if (path && !paths.has(path) && isOwnWork(home, path) && !hidden(path) && await isFolder(path) && await ownFolder(home, path)) paths.set(path, 0);
  }
  for (const path of leftOut(office, home)) if (await isFolder(path)) paths.set(path, 0);
  const projects = [...paths].filter(([path]) => isOwnWork(home, path)).map(([path, at]) => asProject(office, home, path, at, sessions.get(path)?.count ?? 0));
  return { tools: await findTools(home), projects: projects.toSorted((a, b) => b.lastActiveAt - a.lastActiveAt) };
}
