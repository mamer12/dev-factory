import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { parseConfig } from '../server/config.ts';
import { LabelBook } from '../server/labels.ts';
import { Office } from '../server/office.ts';
import { NameBook } from '../server/people.ts';
import type { Department } from '../shared/types.ts';
import { byGroup } from '../web/src/groups.ts';
import { fakeHome, MINUTE, NOW, said, SESSION } from './fixture.ts';

const config = parseConfig({ spaces: [{ id: 'work', name: 'Work', look: 'tower', everythingElseIn: ['/work'] }] });
const title = { type: 'ai-title', aiTitle: 'Morning post' };
const LATER = SESSION.replace('1', '2');

test('your own names show up, survive a restart and can be taken back', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'labels-'));
  const home = fakeHome();
  home.session('/work/shop-api', [said('claude-opus-5-6')], { at: NOW });
  const open = () => new Office(home.source(), config, new NameBook(null), { labels: new LabelBook(folder) });
  const look = async () => { const [d] = (await open().snapshot('work', NOW))!.departments; return [d!.id, d!.name, d!.folderName, d!.group, d!.agents[0]!.name]; };
  const [id, name, , , invented] = await look();
  const book = new LabelBook(folder);
  book.project('work', 'shop-api', 'The shop', 'Clients');
  book.person('work', [SESSION], 'Captain');
  expect(await look()).toEqual([id, 'The shop', name, 'Clients', 'Captain']);
  book.project('work', 'shop-api', '', '');
  book.person('work', [SESSION], '');
  expect(await look()).toEqual([id, name, name, '', invented]);
  expect(readdirSync(folder).filter((f) => !f.endsWith('.before'))).toEqual(['names.work.json']);
});

test('a job that runs again keeps the name you gave it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'labels-'));
  const home = fakeHome();
  home.session('/work/shop', [said('claude-opus-5-6'), title], { at: NOW - 60 * MINUTE });
  home.session('/work/shop', [said('claude-opus-5-6'), title], { id: LATER, at: NOW });
  new LabelBook(folder).person('work', [SESSION], 'Postman');
  const { departments } = (await new Office(home.source(), config, new NameBook(null), { labels: new LabelBook(folder) }).snapshot('work', NOW))!;
  expect(departments[0]!.agents).toMatchObject([{ id: LATER, name: 'Postman', repeats: 2 }]);
});

test('clearing the name of a repeated job clears the names of its older runs too', () => {
  const book = new LabelBook(mkdtempSync(join(tmpdir(), 'labels-')));
  book.person('work', [SESSION], 'Old');
  book.person('work', [LATER, SESSION], 'New');
  expect(book.of('work').people).toEqual({ [LATER]: 'New' });
  book.person('work', [LATER, SESSION], '');
  expect(book.of('work').people).toEqual({});
});

test('a folder called constructor is just a folder', async () => {
  const home = fakeHome();
  home.session('/work/constructor', [said('claude-opus-5-6')], { at: NOW });
  const { departments } = (await new Office(home.source(), config, new NameBook(null)).snapshot('work', NOW))!;
  expect(departments[0]).toMatchObject({ name: 'Constructor', group: '' });
});

test('groups stand together, and projects without one come last', () => {
  const d = (id: string, group: string) => ({ id, group }) as Department;
  expect(byGroup([d('a', ''), d('b', 'Shops'), d('c', 'Apps'), d('e', 'Shops')]).map((g) => [g.group, g.departments.map((x) => x.id)])).toEqual([['Shops', ['b', 'e']], ['Apps', ['c']], ['', ['a']]]);
});

test('a name typed in the app never decides which status file is read', async () => {
  const notes = mkdtempSync(join(tmpdir(), 'notes-'));
  writeFileSync(join(notes, 'sara.txt'), 'Counting cups');
  writeFileSync(join(notes, 'boss.txt'), 'Wrong file');
  const named = parseConfig({ spaces: [{ id: 'work', name: 'Work', look: 'tower', everythingElseIn: ['/work'] }], people: { h1: { name: 'Sara' } }, statusFolders: [notes] });
  const home = fakeHome();
  home.session('/work/shop', [said('claude-opus-5-6')], { at: NOW });
  home.running(5, { sessionId: SESSION, status: 'busy', cwd: '/work/shop' });
  home.helper('/work/shop', 'h1', { agentType: 'x', description: 'Something' }, { rows: [said('claude-opus-5-6')] });
  const book = new LabelBook(mkdtempSync(join(tmpdir(), 'labels-')));
  book.person('work', ['h1'], 'Boss');
  const { departments } = (await new Office(home.source(), named, new NameBook(null), { labels: book }).snapshot('work', NOW))!;
  expect(departments[0]!.agents.find((a) => a.id === 'h1')).toMatchObject({ name: 'Boss', doing: 'Counting cups' });
});
