import { canReadRecords } from '../server/adapter/tool-records.ts';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import type { ProjectRecord } from '../server/adapter/types.ts';
import { isHidden, type OfficeConfig, parseConfig, placeFor } from '../server/config.ts';
import { applySetup, emptyOffice, freshPreferences, PreferencesFile, type SetupAnswers } from '../server/preferences.ts';
import { SetupDesk } from '../server/setup.ts';
import { PACKS, wordsFor } from '../shared/packs.ts';
import type { FoundProject } from '../shared/types.ts';
import { changes, joined, preview, wings } from '../web/src/setup.ts';

let home: string;
const folder = (path: string): string => { const full = join(home, path); mkdirSync(full, { recursive: true }); return full; };
const repo = (path: string): string => { folder(`${path}/.git`); writeFileSync(join(home, path, '.git/HEAD'), 'ref: refs/heads/main'); return join(home, path); };
const answers = (over: Partial<SetupAnswers> = {}): SetupAnswers => ({
  callMe: 'Sam', packs: ['accounting'], tools: ['claude-code'], world: { look: 'mini', time: 'day', layout: 'towers', view: 'walk', mood: 'playful' }, spaces: [{ id: 'main', name: 'My office' }], placed: [], ...over,
});
const desk = (worked: ProjectRecord[] = [], office: OfficeConfig = emptyOffice()) => {
  const used: OfficeConfig[] = [];
  const file = new PreferencesFile(join(home, '.config/dev-factory/preferences.json'));
  return { used, file, desk: new SetupDesk({ use: (c) => { used.push(c); } }, { projects: async () => worked }, file, freshPreferences(office), home) };
};

beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'factory-')); });

describe('looking around', () => {
  test('finds git projects at any usual depth, and ordinary folders an agent has worked in', async () => {
    const deep = repo('Documents/Development/work/shop');
    const near = repo('site');
    const plain = folder('Documents/Clients/Rose');
    const found = await desk([{ cwd: plain, sessionCount: 3, lastActiveAt: 9 }]).desk.scan();
    expect(found.projects.map((p) => p.path).toSorted()).toEqual([deep, near, plain].toSorted());
    expect(found.projects.find((p) => p.path === plain)).toMatchObject({ name: 'Rose', group: 'Documents / Clients', sessions: 3, space: null });
  });

  test('leaves out hidden folders, installed packages and the home folder itself', async () => {
    repo('.cache/tool'); repo('app/node_modules/thing'); repo('Downloads/old');
    const worked = [home, join(home, '.config/secret'), '/etc'].map((cwd) => ({ cwd, sessionCount: 1, lastActiveAt: 1 }));
    folder('.config/secret');
    expect((await desk(worked).desk.scan()).projects).toEqual([]);
  });

  test('names the AI tools that are here and says which ones already show up', async () => {
    folder('.claude'); folder('.codex');
    expect((await desk().desk.scan()).tools).toEqual([{ id: 'claude-code', name: 'Claude Code', shown: true }, { id: 'codex', name: 'Codex', ...(canReadRecords() ? { shown: true } : { shown: false, needsNode: true }) }]);
  });

  test('takes a typed folder only when it exists inside home', async () => {
    const flowers = folder('Flower shop');
    const { desk: d } = desk();
    await expect(d.folder(flowers)).resolves.toMatchObject({ name: 'Flower shop', group: 'Home' });
    for (const bad of ['/etc', home, join(home, 'nothing'), join(home, '../..'), join(home, '.ssh')]) await expect(d.folder(bad)).rejects.toThrow(/folder/);
  });
});

describe('saving the answers', () => {
  test('puts found folders in their place, tells the office and keeps the file private', async () => {
    const shop = repo('shop');
    const { desk: d, used, file } = desk();
    await d.scan();
    d.save(answers({ placed: [{ path: shop, space: 'main' }] }));
    expect(placeFor(used[0]!, shop)).toMatchObject({ spaceId: 'main', name: 'Shop' });
    expect(d.state()).toMatchObject({ done: true, callMe: 'Sam', packs: ['accounting'] });
    expect(file.read()).toMatchObject({ callMe: 'Sam', world: { look: 'mini' } });
    expect(statSync(join(home, '.config/dev-factory/preferences.json')).mode & 0o077).toBe(0);
  });

  test('refuses a folder that was never found', () => {
    const { desk: d, used } = desk();
    expect(() => d.save(answers({ placed: [{ path: '/etc', space: 'main' }] }))).toThrow('Search again');
    expect(used).toEqual([]);
  });

  const two = parseConfig({
    spaces: [
      { id: 'work', name: 'Work', look: 'tower', departments: [{ name: 'Shop', folders: ['/h/shop*'] }], everythingElseIn: ['/h/work'] },
      { id: 'personal', name: 'Personal', look: 'courtyard', departments: [{ name: 'Blog', folders: ['/h/blog'] }] },
    ],
  });
  const both = [{ id: 'work', name: 'Studio' }, { id: 'personal', name: 'Home' }];

  test('moves one folder out of a group and leaves the rest of the group alone', () => {
    const { office } = applySetup(freshPreferences(two), answers({ spaces: both, placed: [{ path: '/h/shop-old', space: 'personal' }] }));
    expect(placeFor(office, '/h/shop-old')?.spaceId).toBe('personal');
    expect(placeFor(office, '/h/shop-new')?.spaceId).toBe('work');
    expect(office.spaces.map((s) => s.name)).toEqual(['Studio', 'Home']);
  });

  test('leaves a folder out, and lets it back in later', () => {
    const out = applySetup(freshPreferences(two), answers({ spaces: both, placed: [{ path: '/h/blog', space: null }] }));
    expect(out.office.hide).toEqual(['/h/blog']);
    const back = applySetup(out, answers({ spaces: both, placed: [{ path: '/h/blog', space: 'personal' }] }));
    expect(back.office.hide).toEqual([]);
    expect(placeFor(back.office, '/h/blog')?.spaceId).toBe('personal');
  });

  test('joining two spaces keeps every project', () => {
    const { office } = applySetup(freshPreferences(two), answers({ spaces: [{ id: 'work', name: 'All' }] }));
    expect(['/h/shop1', '/h/work/x', '/h/blog'].map((p) => placeFor(office, p)?.spaceId)).toEqual(['work', 'work', 'work']);
  });
});

describe('folders that are easy to get wrong', () => {
  const spaces = [{ id: 'work', name: 'Work' }, { id: 'personal', name: 'Personal' }];
  const office = (work: string[], personal: string[] = [], hide: string[] = []): OfficeConfig => parseConfig({
    hide,
    spaces: [['work', work], ['personal', personal]].map(([id, folders]) => ({ id, name: id, look: 'tower', departments: (folders as string[]).length ? [{ name: `${id as string} things`, folders }] : [] })),
  });
  const after = (start: OfficeConfig, path: string, space: string | null) => applySetup(freshPreferences(start), answers({ spaces, placed: [{ path, space }] })).office;

  test('moves and brings back a folder that was written with ~', () => {
    const path = join(homedir(), 'thing');
    expect(placeFor(after(office(['~/thing/']), path, 'personal'), path)?.spaceId).toBe('personal');
    expect(after(office([], [], ['~/thing']), path, 'personal').hide).toEqual([]);
  });

  test('a real folder with a star in its name does not pull others along', () => {
    const next = after(office(['/h/app-work']), '/h/app*', 'personal');
    expect(['/h/app*', '/h/app*/src', '/h/app-work', '/h/apple'].map((p) => placeFor(next, p)?.spaceId)).toEqual(['personal', 'personal', 'work', undefined]);
    expect(isHidden(after(office([]), '/h/app*', null), '/h/apple')).toBe(false);
  });

  test('a wide folder does not take what the other space claims more closely', () => {
    const wide = after(office(['/h/docs/work/shop*']), '/h/docs', 'personal');
    expect(placeFor(wide, '/h/docs/work/shop-api')?.spaceId).toBe('work');
    expect(placeFor(wide, '/h/docs/letters')?.spaceId).toBe('personal');
  });

  test('what was left out is not searched, but a single folder can be brought back', async () => {
    const [quiet, inner] = [repo('quiet'), repo('attic/box')];
    repo('open');
    const start = parseConfig({ spaces: [{ id: 'main', name: 'x', look: 'tower' }], hide: [quiet, join(home, 'attic')] });
    const { desk: d } = desk([{ cwd: inner, sessionCount: 1, lastActiveAt: 1 }], start);
    expect((await d.scan()).projects.map((p) => [p.name, p.hidden]).toSorted()).toEqual([['Attic', true], ['Open', false], ['Quiet', true]]);
    await expect(d.folder(inner)).rejects.toThrow('left out');
    await expect(d.folder(quiet)).resolves.toMatchObject({ hidden: true });
  });

  test('a link cannot lead out of the home folder or into a hidden one', async () => {
    folder('.ssh');
    symlinkSync('/etc', join(home, 'out'));
    symlinkSync(join(home, '.ssh'), join(home, 'keys'));
    const { desk: d } = desk([{ cwd: join(home, 'out'), sessionCount: 1, lastActiveAt: 1 }]);
    for (const link of ['out', 'keys']) await expect(d.folder(join(home, link))).rejects.toThrow('outside');
    expect((await d.scan()).projects).toEqual([]);
  });

  test('a folder without any letters in its name can still be saved', () => {
    expect(placeFor(after(office([]), '/h/___', 'work'), '/h/___')?.name).toBe('___');
  });
});

describe('the preferences file', () => {
  test('is empty at first, keeps the version before and never swallows a damaged one', () => {
    const path = join(home, 'p.json');
    const file = new PreferencesFile(path);
    expect(file.read()).toBeNull();
    const first = freshPreferences(emptyOffice());
    file.write(first);
    file.write({ ...first, callMe: 'Sam' });
    expect(file.read()?.callMe).toBe('Sam');
    expect(JSON.parse(readFileSync(`${path}.before`, 'utf8'))).toMatchObject({ callMe: '' });
    writeFileSync(path, '{ broken');
    expect(() => file.read()).toThrow('Could not read');
    writeFileSync(path, JSON.stringify({ ...first, schemaVersion: 2 }));
    expect(() => file.read()).toThrow('newer version');
  });

  test('a city saved when evening was still a look opens as a realistic evening', () => {
    const path = join(home, 'old.json');
    writeFileSync(path, JSON.stringify({ ...freshPreferences(emptyOffice()), world: { look: 'evening', layout: 'street', view: 'walk', mood: 'calm' } }));
    expect(new PreferencesFile(path).read()?.world).toEqual({ look: 'real', time: 'evening', layout: 'street', view: 'walk', mood: 'calm' });
    writeFileSync(path, JSON.stringify({ ...freshPreferences(emptyOffice()), world: { look: 'mini', layout: 'street', view: 'walk', mood: 'calm' } }));
    expect(new PreferencesFile(path).read()?.world.time).toBe('clock');
  });
});

test('one profession brings its own words, several share the plain ones', () => {
  expect(wordsFor(['legal'])).toEqual(['Matter', 'Matters']);
  expect(wordsFor(['legal', 'sales'])).toEqual(['Project', 'Projects']);
  expect(wordsFor([])).toEqual(['Project', 'Projects']);
  expect(new Set(PACKS.map((p) => p.id)).size).toBe(PACKS.length);
});

describe('while choosing', () => {
  const p = (path: string, over: Partial<FoundProject> = {}): FoundProject => ({ path, name: path.slice(1), group: 'Home', lastActiveAt: 0, sessions: 0, space: null, hidden: false, ...over });
  const main = [{ id: 'main', name: 'My office' }];
  const two = wings(2, main);

  test('with one space everything found belongs to it, except what was left out', () => {
    const list = [p('/a'), p('/b', { hidden: true }), p('/c', { space: 'main' })];
    expect(changes(list, { spaces: main, places: new Map() })).toEqual([{ path: '/a', space: 'main' }]);
    expect(changes(list, { spaces: main, places: new Map([['/c', null], ['/b', 'main']]) })).toEqual([{ path: '/a', space: 'main' }, { path: '/b', space: 'main' }, { path: '/c', space: null }]);
  });

  test('with two spaces nothing is guessed', () => {
    expect(two.map((s) => s.name)).toEqual(['Work', 'Personal']);
    expect(changes([p('/a'), p('/b')], { spaces: two, places: new Map([['/b', 'personal']]) })).toEqual([{ path: '/b', space: 'personal' }]);
  });

  test('going to one space and back keeps the spaces that were there', () => {
    const existed = [{ id: 'studio', name: 'Studio' }, { id: 'home', name: 'Home' }];
    expect(wings(2, wings(1, existed), existed)).toEqual(existed);
    expect(wings(1, two, main)).toEqual(main);
  });

  test('searching again keeps the folders that were typed in', () => {
    const typed = { tools: [], projects: [p('/typed'), p('/a')] };
    expect(joined(typed, { tools: [], projects: [p('/a'), p('/b')] }).projects.map((x) => x.path)).toEqual(['/typed', '/a', '/b']);
  });

  test('the city shows only what has a place, and nobody in it', () => {
    const { snapshot } = preview([p('/a'), p('/b')], { spaces: two, places: new Map([['/b', 'personal']]) });
    expect(snapshot.departments.map((d) => [d.name, d.agents.length])).toEqual([['b', 0]]);
    expect(preview([], { spaces: main, places: new Map() }).snapshot.departments).toHaveLength(1);
  });
});

test('an idea becomes a project in its own folder, and nothing that exists is touched', async () => {
  const shop = repo('makers/shop');
  const { desk: setup, used } = desk([{ cwd: shop, lastActiveAt: 1, sessionCount: 1 }]);
  await setup.scan();
  const space = setup.spaces()[0]!.id;
  expect(await setup.create(space, shop, 'Loyalty  card: ../../x', 'Guests come back.')).toBe('loyalty-card-x');
  const path = realpathSync(join(home, 'makers', 'loyalty-card-x'));
  expect(readFileSync(join(path, 'README.md'), 'utf8')).toBe('# Loyalty card: ../../x\n\nGuests come back.\n');
  expect(used.at(-1)!.spaces[0]!.departments.at(-1)).toMatchObject({ name: 'Loyalty card: ../../x' });
  writeFileSync(join(path, 'README.md'), 'mine');
  await expect(setup.create(space, shop, 'Loyalty card x', 'Other')).rejects.toThrow('already a project');
  await expect(setup.create(space, shop, 'Tea', '', ['tea'])).rejects.toThrow('already a project');
  folder('makers/taken');
  await expect(setup.create(space, shop, 'Taken', '')).rejects.toThrow('already something');
  expect((await setup.scan()).projects.map((p) => p.path)).toContain(path);
  expect(readFileSync(join(path, 'README.md'), 'utf8')).toBe('mine');
  await expect(setup.create(space, shop, '../..', '')).rejects.toThrow('letter or number');
  await expect(setup.create('nowhere', shop, 'New', '')).rejects.toThrow('No such space');
  await expect(setup.create(space, '/etc/passwd', 'New', '')).rejects.toThrow('nothing was made');
  await expect(setup.create(space, shop, '\u2764\uFE0F \u3164', '')).rejects.toThrow('letter or number');
  expect(await setup.create(space, folder('lone'), 'Next to lone', '')).toBe('next-to-lone'); // a project right in the home folder
});

test('a project that cannot be saved leaves no folder behind, so it can be tried again', async () => {
  const shop = repo('bakers/shop');
  const office = emptyOffice();
  const broken = new SetupDesk({ use: () => undefined }, { projects: async () => [] }, { write: () => { throw new Error('disk is full'); } }, freshPreferences(office), home);
  await expect(broken.create(broken.spaces()[0]!.id, shop, 'Bread club', '')).rejects.toThrow('nothing was changed');
  expect(existsSync(join(home, 'bakers', 'bread-club'))).toBe(false);
});

test('two new projects of one name at the same time do not end up sharing an office', async () => {
  const [here, there] = [repo('east/shop'), repo('west/shop')];
  const { desk: setup } = desk([{ cwd: here, lastActiveAt: 1, sessionCount: 1 }]);
  await setup.scan();
  const space = setup.spaces()[0]!.id;
  const made = await Promise.allSettled([setup.create(space, here, 'Twins', ''), setup.create(space, there, 'Twins', '')]);
  expect(made.map((m) => m.status).toSorted()).toEqual(['fulfilled', 'rejected']);
  expect([existsSync(join(home, 'east', 'twins')), existsSync(join(home, 'west', 'twins'))].filter(Boolean)).toHaveLength(1);
});
