import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { parseConfig } from '../server/config.ts';
import { Folders } from '../server/folders.ts';
import { Office } from '../server/office.ts';
import { NameBook } from '../server/people.ts';
import type { Agent, Department, Snapshot, State } from '../shared/types.ts';
import { find, standing } from '../web/src/find.ts';
import { fakeHome, NOW, said, SESSION } from './fixture.ts';

let root = '';
const git = (cwd: string, ...args: string[]): void => { execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, stdio: 'ignore' }); };

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'diwan-find-'));
  for (const name of ['shop', 'secret-plan', 'not-a-project', '.hidden']) mkdirSync(join(root, name));
  for (const name of ['shop', 'secret-plan', '.hidden']) git(join(root, name), 'init', '-q');
  git(join(root, 'shop'), 'commit', '-q', '--allow-empty', '-m', 'first');
  git(join(root, 'shop'), 'worktree', 'add', '-q', '../shop-new-look', '-b', 'look');
  mkdirSync(join(root, 'broken'));
  writeFileSync(join(root, 'broken/.git'), 'nonsense');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

test('finds git projects, and knows which folders are extra copies', async () => {
  const found = await new Folders().find([root, '/does/not/exist'], [join(root, 'shop')]);
  expect(found.map((f) => [f.path, f.repo].map((p) => p.slice(root.length + 1))).sort()).toEqual([['secret-plan', 'secret-plan'], ['shop', 'shop'], ['shop-new-look', 'shop']]);
  expect(found.every((f) => Date.now() - f.lastActiveAt < 60_000)).toBe(true);
});

test('every project gets one office, copies share it, and hidden folders never appear', async () => {
  const config = parseConfig({ hide: [`${root}/secret*`], spaces: [{ id: 'work', name: 'Work', look: 'tower', everythingElseIn: [root] }, { id: 'personal', name: 'Personal', look: 'courtyard' }] });
  const office = new Office(fakeHome().source(), config, new NameBook(null));
  const work = (await office.snapshot('work'))!;
  expect(work.departments.map((d) => [d.name, d.agents.length])).toEqual([['Shop', 0]]);
  expect(JSON.stringify(work)).not.toMatch(/secret/i);
  expect((await office.snapshot('personal'))!.departments).toEqual([]);
});

test('a session in an extra copy joins the main project, is hidden with it, and is not counted as unsorted', async () => {
  const home = fakeHome();
  mkdirSync(join(root, 'shop-new-look/deep'), { recursive: true });
  home.session(join(root, 'shop-new-look/deep'), [said('claude-opus-5-6')], { at: NOW });
  const spaces = [{ id: 'work', name: 'Work', look: 'tower', everythingElseIn: [root] }];
  const seen = async (hide: string[]) => (await new Office(home.source(), parseConfig({ hide, spaces }), new NameBook(null)).snapshot('work', NOW))!;
  expect((await seen([`${root}/secret*`])).departments.map((d) => [d.name, d.agents.map((a) => a.id)])).toEqual([['Shop', [SESSION]]]);
  const hidden = await seen([`${root}/secret*`, `${root}/shop`]);
  expect([hidden.departments, hidden.unsorted]).toEqual([[], 0]);
});

test('an extra copy never moves to the space of its main project', async () => {
  const config = parseConfig({ spaces: [
    { id: 'work', name: 'Work', look: 'tower', departments: [{ name: 'Shop', folders: [`${root}/shop`] }] },
    { id: 'personal', name: 'Personal', look: 'courtyard', departments: [{ name: 'Mine', folders: [`${root}/shop-new-look`] }] },
  ] });
  const office = new Office(fakeHome().source(), config, new NameBook(null));
  expect((await office.snapshot('work'))!.departments.map((d) => d.name)).toEqual(['Shop']);
  expect((await office.snapshot('personal'))!.departments.map((d) => d.name)).toEqual(['Mine']);
});

const agent = (name: string, state: State, more: Partial<Agent> = {}): Agent => ({
  id: name, name, rank: 'lead', level: 'staff', model: 'Opus 5.6', role: '', state, doing: '', activity: '', assignedBy: null, startedAt: 0, lastActiveAt: 0, helpers: 0, reach: 'copy', memoryTokens: null, repeats: 1, ...more,
});
const room = (name: string, lastActiveAt: number, agents: Agent[] = []): Department => ({ id: name.toLowerCase(), name, folderName: name, group: '', kind: 'desk', agents, resting: 0, lastActiveAt });
const snapshot: Snapshot = {
  space: 'work', spaceName: 'Work', handovers: [], parcels: [], machine: { load: 0, cores: 1 }, unsorted: 0,
  departments: [room('Middleware', 9, [agent('Omar', 'working', { doing: 'Fixing the payment page' }), agent('Sara', 'needs_you')]), room('Atelier', 8), room('Café (old)', 7, [agent('مها', 'quiet')])],
};
const ids = (typed: string): string[] => find(snapshot, typed).map((h) => h.id);

test('before typing, whoever needs you comes first', () => { expect(ids(' ')).toEqual(['Sara', 'middleware', 'atelier', 'café (old)']); });

test('finds by name, task, accents, Arabic and several words, and copes with symbols', () => {
  expect(ids('ate')).toEqual(['atelier']);
  expect(ids('payment')).toEqual(['Omar']);
  expect(ids('cafe')[0]).toBe('café (old)');
  expect(ids('مها')).toEqual(['مها']);
  expect(ids('omar middle')).toEqual(['Omar']);
  expect(ids('middleware')[0]).toBe('middleware');
  expect(ids('(old')[0]).toBe('café (old)');
  expect(ids('[')).toEqual([]);
});

test('old empty offices stay out of the 3D view until picked', () => {
  const now = 100 * 24 * 3_600_000;
  const all = [room('Old', 0), room('Fresh', now - 1000), room('Busy', 0, [agent('A', 'working')])];
  expect(standing(all, null, now).map((d) => d.name)).toEqual(['Fresh', 'Busy']);
  expect(standing(all, 'old', now).map((d) => d.name)).toEqual(['Old', 'Fresh', 'Busy']);
});
