import { open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import type { Cabinet, Card, Drawer, DrawerId } from '../shared/types.ts';
import { clean } from '../shared/text.ts';

const FRESH_FOR = 30_000;
const HEAD_BYTES = 4096;
const MOST_SETTINGS = 4 * 1024 * 1024;
const MOST_CARDS = 600;
const DEEPEST = 4;

interface Where { claudeDir: string; accountFile: string }
const usual = (): Where => ({ claudeDir: process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), accountFile: join(homedir(), '.claude.json') });

type Json = Readonly<Record<string, unknown>>;
const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const keysOf = (value: unknown): string[] => (isJson(value) ? Object.keys(value) : []);
const names = (dir: string): Promise<string[]> => readdir(dir).catch(() => []);
const isThere = (path: string): Promise<boolean> => stat(path).then((s) => s.isFile(), () => false);

async function settings(path: string): Promise<Json> {
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > MOST_SETTINGS) return {};
    const value: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isJson(value) ? value : {};
  } catch { return {}; } // missing or being written right now: the drawer is simply empty
}

/** Only the first lines of a skill or agent, where it says what it is for. */
async function about(path: string): Promise<string> {
  if (!(await isThere(path))) return ''; // opening a pipe would wait forever
  const file = await open(path).catch(() => null);
  if (!file) return '';
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0);
    const front = /^---\r?\n([\s\S]*?)(?:\r?\n---|$)/.exec(buffer.toString('utf8', 0, bytesRead))?.[1] ?? '';
    const [, first = '', more = ''] = /^description:[ \t]*(.*)((?:\r?\n[ \t]+.*)*)/m.exec(front) ?? [];
    return clean(`${/^[>|][+-]?$/.test(first.trim()) ? '' : first} ${more}`.trim().replace(/^["']|["']$/g, ''), 150);
  } catch { return ''; } finally { await file.close(); }
}

const card = (name: string, text = ''): Card => ({ name: clean(name, 70) || 'Without a name', about: text });
const drawer = (id: DrawerId, cards: readonly Card[]): Drawer => ({ id, cards: cards.toSorted((a, b) => a.name.localeCompare(b.name)).slice(0, MOST_CARDS), total: cards.length });
const markdown = (files: readonly string[]): string[] => files.filter((f) => f.endsWith('.md') && f !== 'README.md');
const bare = (file: string): string => file.replace(/\.md$/, '');

async function folders(dir: string, isRead: boolean): Promise<Card[]> {
  const found = await Promise.all((await names(dir)).map(async (name) => {
    const path = join(dir, name, 'SKILL.md');
    return await isThere(path) ? [card(name, isRead ? await about(path) : '')] : [];
  }));
  return found.flat();
}

async function files(dir: string, isRead: boolean): Promise<Card[]> {
  return Promise.all(markdown(await names(dir)).map(async (f) => card(bare(f), isRead ? await about(join(dir, f)) : '')));
}

/** Notes in a folder and the folders in it. Linked folders are left out, so a loop cannot run forever. */
async function notes(dir: string, depth = 0): Promise<string[]> {
  const found = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const inner = await Promise.all(found.filter((f) => f.isDirectory() && depth < DEEPEST).map(async (f) => (await notes(join(dir, f.name), depth + 1)).map((n) => `${f.name}/${n}`)));
  return [...found.filter((f) => !f.isDirectory()).map((f) => f.name), ...inner.flat()];
}

/** A folder of a project, unless it is a link to somewhere outside: that could belong to another space. */
async function within(project: string, part: string): Promise<string | null> {
  try {
    const [home, there] = await Promise.all([realpath(project), realpath(join(project, part))]);
    return there.startsWith(home + sep) ? there : null;
  } catch { return null; }
}

/** What counts for every project. Commands of hooks and addresses of connectors are left out on purpose: they can hold passwords. */
async function shared({ claudeDir, accountFile }: Where): Promise<Drawer[]> {
  const at = (...parts: string[]): string => join(claudeDir, ...parts);
  const [set, account, hasNote, skills, agents, commands, schedules, rules] = await Promise.all([
    settings(at('settings.json')), settings(accountFile), isThere(at('CLAUDE.md')),
    folders(at('skills'), true), files(at('agents'), true), files(at('commands'), true), folders(at('scheduled-tasks'), false),
    notes(at('rules')),
  ]);
  const hooks = isJson(set.hooks) ? Object.entries(set.hooks) : [];
  const plugins = isJson(set.enabledPlugins) ? Object.entries(set.enabledPlugins) : [];
  const permissions = isJson(set.permissions) ? Object.entries(set.permissions) : [];
  const RULES = { allow: 'allowed without asking', ask: 'ask first', deny: 'never allowed' } as const;
  return [
    drawer('instructions', [...(hasNote ? [card('CLAUDE.md', 'Read at the start of every session')] : []), ...markdown(rules).map((f) => card(bare(f).replaceAll('/', ', ')))]),
    drawer('skills', skills), drawer('agents', agents), drawer('commands', commands), 
    // A job can belong to one space only, so its name stays out of the shared part.
    drawer('schedules', schedules.length ? [card(`${schedules.length} set up`, 'Their names stay hidden, because a job can belong to one space only')] : []),
    drawer('plugins', plugins.map(([name, on]) => card(name.split('@')[0]!, on ? 'On' : 'Off'))),
    drawer('connectors', keysOf(account.mcpServers).map((name) => card(name))),
    drawer('hooks', hooks.filter(([, list]) => Array.isArray(list) && list.length > 0).map(([event, list]) => card(event, `${(list as unknown[]).length} set`))),
    drawer('permissions', permissions.flatMap(([kind, list]) => (Object.hasOwn(RULES, kind) && Array.isArray(list) && list.length ? [card(`${list.length} ${RULES[kind as keyof typeof RULES]}`)] : []))),
  ].filter((d) => d.total > 0);
}

/** How Claude Code names the folder it keeps for a project. Two projects can end up with the same one. */
const slugOf = (path: string): string => path.replace(/[^A-Za-z0-9]/g, '-');

/** In a project folder only the names of files are looked at, never what is in them. */
async function own(paths: readonly string[], claudeDir: string, isShared: (slug: string) => boolean): Promise<Drawer[]> {
  const all = await Promise.all(paths.map(async (path) => {
    const slug = slugOf(path);
    const [skillsAt, agentsAt, commandsAt] = await Promise.all(['skills', 'agents', 'commands'].map((part) => within(path, join('.claude', part))));
    const [note, inner, skills, agents, commands, memory] = await Promise.all([
      isThere(join(path, 'CLAUDE.md')), isThere(join(path, '.claude/CLAUDE.md')), skillsAt ? folders(skillsAt, false) : [],
      agentsAt ? files(agentsAt, false) : [], commandsAt ? files(commandsAt, false) : [], isShared(slug) ? [] : names(join(claudeDir, 'projects', slug, 'memory')),
    ]);
    return { instructions: note || inner ? [card('CLAUDE.md')] : [], memory: markdown(memory).filter((f) => f !== 'MEMORY.md').map((f) => card(bare(f).replace(/[-_]+/g, ' '))), skills, agents, commands };
  }));
  return (['instructions', 'memory', 'skills', 'agents', 'commands'] as const).map((id) => drawer(id, all.flatMap((a) => a[id]))).filter((d) => d.total > 0);
}

export class Cabinets {
  readonly #where: Where;
  readonly #kept = new Map<string, { at: number; cabinet: Promise<Cabinet> }>();
  constructor(where: Where = usual()) { this.#where = where; }

  of(projects: readonly { id: string; name: string; paths: readonly string[] }[], known: readonly string[] = [], now = Date.now()): Promise<Cabinet> {
    const mine = projects.flatMap((p) => p.paths);
    const everyone = [...new Set([...known, ...mine])];
    const slugs = mine.map(slugOf);
    const clashes = new Set(slugs.filter((slug) => everyone.filter((path) => slugOf(path) === slug).length > 1));
    const key = JSON.stringify([projects, [...clashes]]);
    const kept = this.#kept.get(key);
    if (kept && now - kept.at < FRESH_FOR) return kept.cabinet;
    const cabinet = Promise.all([shared(this.#where), Promise.all(projects.map(async ({ id, name, paths }) => ({ id, name, drawers: await own(paths, this.#where.claudeDir, (slug) => clashes.has(slug)) })))])
      .then(([everywhere, ownOnes]): Cabinet => ({ tool: 'Claude Code', everywhere, projects: ownOnes.filter((p) => p.drawers.length > 0) }));
    this.#kept.clear();
    this.#kept.set(key, { at: now, cabinet });
    return cabinet;
  }
}
