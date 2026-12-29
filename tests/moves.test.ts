import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import type { AgentSource, SessionRecord, SubagentRecord } from '../server/adapter/types.ts';
import { parseConfig } from '../server/config.ts';
import { LabelBook } from '../server/labels.ts';
import { moveAlong } from '../server/moves.ts';
import { Office } from '../server/office.ts';
import { NameBook } from '../server/people.ts';
import { RoutineDesk } from '../server/routines.ts';
import { Shelf } from '../server/shelf.ts';

const NOW = Date.now();
const MIN = 60_000;
const session = (id: string, part: Partial<SessionRecord> = {}): SessionRecord => ({
  id, cwd: '/a/shop', title: `Job ${id}`, summary: '', needsAnswer: false, model: '', live: null, elsewhere: true, lastTool: null, lastActiveAt: NOW - 5 * MIN, startedAt: NOW - 60 * MIN, memoryTokens: null, ...part,
});
const helper = (id: string, part: Partial<SubagentRecord> = {}): SubagentRecord => ({
  id, sessionId: 'x', parentId: null, description: 'Dig', agentType: null, model: '', finished: false, lastTool: null, startedAt: NOW - 9 * MIN, lastActiveAt: NOW - 5 * MIN, finishedAt: null, ...part,
});
const sourceOf = (sessions: SessionRecord[], team: Record<string, SubagentRecord[]> = {}): AgentSource => ({
  projects: async () => [{ cwd: '/a/shop', lastActiveAt: NOW, sessionCount: sessions.length }], sessions: async () => sessions, subagents: async (s) => team[s.id] ?? [], talk: async () => null,
});
const arranged = (space: 'work' | 'home') => parseConfig({ spaces: [{ id: 'work', name: 'Work', look: 'tower', everythingElseIn: space === 'work' ? ['/a'] : [] }, { id: 'home', name: 'Home', look: 'courtyard', everythingElseIn: space === 'home' ? ['/a'] : [] }] });
const folder = (): string => mkdtempSync(join(tmpdir(), 'moves-'));

test('an agent of another tool that went silent is quiet, not finished, and leaves nothing on the shelf', async () => {
  const source = sourceOf([session('done', { tool: 'opencode' }), session('silent', { tool: 'codex', isUnsure: true }), session('team', { tool: 'codex', isUnsure: true })], {
    silent: [helper('dug'), helper('gone', { lastActiveAt: NOW - 30 * MIN })], team: [helper('digs', { lastActiveAt: NOW - 1000 })],
  });
  const { departments: [shop], parcels, handovers } = (await new Office(source, arranged('work'), new NameBook(null)).snapshot('work', NOW))!;
  expect(Object.fromEntries(shop!.agents.map((a) => [a.id, a.state]))).toEqual({ done: 'finished', silent: 'quiet', dug: 'quiet', team: 'waiting_helper', digs: 'working' });
  expect(parcels.map((p) => [p.agentId, p.tool])).toEqual([['done', 'OpenCode']]);
  expect(handovers.filter((h) => h.kind === 'reported')).toEqual([]);
});

test('a helper of another tool that has been silent for days keeps nobody waiting', async () => {
  const old = { lastActiveAt: NOW - 72 * 60 * MIN };
  const source = sourceOf([session('lead', { tool: 'codex', isUnsure: true, ...old })], { lead: [helper('a', old), helper('b', { parentId: 'a', ...old })] });
  const { departments: [shop] } = (await new Office(source, arranged('work'), new NameBook(null)).snapshot('work', NOW))!;
  expect(shop!.agents.map((a) => [a.id, a.state, a.helpers])).toEqual([['lead', 'quiet', 0]]);
});

test('one that cannot follow a move does not keep the others from it', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const office = new Office(sourceOf([session('a')]), arranged('work'), new NameBook(null));
  const follow = vi.fn();
  await moveAlong(office, ['work', 'home'], () => office.use(arranged('home')), [{ follow: () => { throw new Error('disk full'); } }, { follow }]);
  expect([follow.mock.calls.length, error.mock.calls.length]).toEqual([1, 1]);
  error.mockRestore();
});

test('names, ticks and routines go along when a project moves, and nothing stays behind', async () => {
  const source = sourceOf([session('a'), session('b', { title: 'Job a', lastActiveAt: NOW - 50 * MIN })]); // b is an earlier run of a
  const [labels, shelf] = [new LabelBook(folder()), new Shelf(folder())];
  const chats = { begin: vi.fn(async () => 'chat'), isBusy: () => false, folder: async () => '/a/shop' };
  const routines = new RoutineDesk({ chats, spaces: () => ['work', 'home'], folder: folder() });
  const office = new Office(source, arranged('work'), new NameBook(null), { labels, filed: (space, id, at) => shelf.filed(space, id, at) });
  const id = (await office.snapshot('work', NOW))!.departments[0]!.id;
  labels.project('work', id, 'The shop', 'Clients');
  labels.person('work', ['b'], 'Captain');
  labels.person('work', ['stranger'], 'Someone else');
  shelf.file('work', [{ agentId: 'a', at: NOW }, { agentId: 'stranger', at: NOW }], 'kept');
  await routines.save('work', null, { title: 'Sum up', text: 'Sum up', when: { type: 'hours', every: 2 }, projectId: id, work: { folderId: 'abcdefabcdef', isTrusted: false, agent: null, model: null, mode: 'look', stopAtUsd: 1 } });
  await routines.save('work', null, { title: 'Call the baker', text: '', when: { type: 'hours', every: 2 }, projectId: null, work: null });

  await moveAlong(office, ['work', 'home'], () => office.use(arranged('home')), [labels, shelf, routines]);
  const [shop] = (await office.snapshot('home', NOW))!.departments;
  expect([shop!.name, shop!.group, shop!.agents[0]!.name]).toEqual(['The shop', 'Clients', 'Captain']);
  expect([shelf.filed('home', 'a', NOW), shelf.filed('work', 'a', NOW), shelf.filed('work', 'stranger', NOW)]).toEqual(['kept', null, 'kept']);
  expect(labels.of('work')).toMatchObject({ projects: {}, people: { stranger: 'Someone else' } });
  expect([routines.list('work').map((r) => r.title), routines.list('home').map((r) => [r.title, r.projectId, r.isOn])]).toEqual([['Call the baker'], [['Sum up', shop!.id, true]]]);
});

test('chats stay readable when their tool is switched off for the town', async () => {
  const office = new Office(sourceOf([]), arranged('work'), new NameBook(null), { labels: new LabelBook(folder()), filed: () => null, talks: sourceOf([session('chat')]) });
  expect((await office.conversations('work', 0)).map((c) => c.session.id)).toEqual(['chat']);
});

test('an id that is a path is never read as a file of its own words', async () => {
  const at = folder();
  const config = { ...arranged('work'), statusFolders: [join(at, 'status')] };
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync(join(at, 'status'));
  writeFileSync(join(at, 'secret.txt'), 'private words');
  const office = new Office(sourceOf([session('a', { tool: 'codex', live: 'busy' })], { a: [helper('../secret', { lastActiveAt: NOW })] }), config, new NameBook(null));
  expect(JSON.stringify(await office.snapshot('work', NOW))).not.toContain('private words');
});
