import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { ManySources } from '../server/adapter/many.ts';
import { canReadRecords, CodexSource, OpenCodeSource } from '../server/adapter/tool-records.ts';
import type { AgentSource, SessionRecord } from '../server/adapter/types.ts';

const NOW = 1_800_000_000_000;
const MIN = 60_000;
/** Made-up records. Node 20 has no reader for them, so there these tests are skipped. */
const records = test.skipIf(!canReadRecords());
function book(name: string, sql: string): string {
  const folder = mkdtempSync(join(tmpdir(), 'tools-'));
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: new (p: string) => { exec(s: string): void; close(): void } };
  const db = new DatabaseSync(join(folder, name));
  db.exec(sql);
  db.close();
  return folder;
}

const OPEN = `
create table session (id text, parent_id text, directory text, title text, agent text, model text, time_created integer, time_updated integer, time_archived integer);
create table message (id text, session_id text, time_created integer, data text);
create table part (id text, message_id text, time_created integer, data text);
insert into session values
 ('lead', null, '/shop', 'Plan the garden', 'build', '{"id":"kimi-k3"}', ${NOW - 60 * MIN}, ${NOW - 20 * MIN}, null),
 ('kid', 'lead', '/shop', 'Look up seeds (@explore subagent)', 'explore', '{"id":"kimi-k3"}', ${NOW - 9 * MIN}, ${NOW - MIN}, null),
 ('grandkid', 'kid', '/shop', 'Count them', 'general', null, ${NOW - 8 * MIN}, ${NOW - 7 * MIN}, null),
 ('asks', null, '/shop', 'New session - 2027', 'build', null, ${NOW - 5 * MIN}, ${NOW - 2 * MIN}, null),
 ('throwaway', null, '${tmpdir()}/job', 'Job', 'build', null, ${NOW - MIN}, ${NOW - MIN}, null),
 ('gone', null, '/shop', 'Old', 'build', null, 1, 2, null),
 ('shelved', null, '/shop', 'Put away', 'build', null, ${NOW - MIN}, ${NOW - MIN}, ${NOW});
insert into message values ('m0', 'kid', 1, '{"role":"assistant","time":{"completed":5}}'), ('m1', 'kid', 2, '{"role":"assistant","time":{"created":2}}'),
 ('m2', 'grandkid', 1, '{"role":"assistant","time":{"completed":5}}'), ('m3', 'asks', 1, '{"role":"assistant","time":{"created":2}}');
insert into part values ('p1', 'm1', 1, '{"type":"tool","tool":"grep","state":{"status":"running","input":{"pattern":"private"}}}'), ('p2', 'm3', 1, '{"type":"tool","tool":"question","state":{"status":"running"}}');`;

records('OpenCode: who works, who asks and who helps whom, without a word of what was said', async () => {
  const source = new OpenCodeSource(join(book('opencode.db', OPEN), 'opencode.db'), () => NOW);
  const all = await source.sessions(NOW - 60 * MIN);
  expect(all.map((s) => [s.id, s.title, s.live, s.needsAnswer, s.model])).toEqual([['lead', 'Plan the garden', 'busy', false, 'kimi-k3'], ['asks', '', null, true, '']]);
  expect(all[0]!.lastActiveAt).toBe(NOW - MIN); // a helper at work keeps the lead here
  expect((await source.subagents(all[0]!)).map((h) => [h.id, h.parentId, h.description, h.finished, h.lastTool])).toEqual([['kid', null, 'Look up seeds', false, 'Grep'], ['grandkid', 'kid', 'Count them', true, null]]);
  expect(await source.projects()).toEqual([{ cwd: '/shop', lastActiveAt: NOW - MIN, sessionCount: 4 }]);
  expect(JSON.stringify(all)).not.toContain('private');
});

const seconds = (ms: number): number => Math.floor(ms / 1000);
const CODEX = `
create table threads (id text, cwd text, title text, name text, first_user_message text, source text, agent_role text, agent_path text, model text, created_at integer, updated_at integer, archived integer);
insert into threads values
 ('lead', '/shop', 'my password is rose, please water', null, 'my password is rose, please water the plants', 'vscode', null, null, 'gpt-6-astra', 1, ${seconds(NOW - 30_000)}, 0),
 ('named', '/shop', 'x', 'Water plan', 'x', 'cli', null, null, 'gpt-6-astra', 1, ${seconds(NOW - 5 * MIN)}, 0),
 ('kid', '/shop', 't', null, 't', '{"subagent":{"thread_spawn":{"parent_thread_id":"lead","agent_path":"/root/plant_check"}}}', null, null, 'gpt-6-luna', 1, ${seconds(NOW - 5 * MIN)}, 0),
 ('other', '/shop', 't', null, 't', '{"subagent":{"thread_spawn":{"parent_thread_id":"named","agent_path":"/root/else"}}}', null, null, '', 1, ${seconds(NOW)}, 0);`;

records('Codex: a chat named after your first message stays without a name', async () => {
  const source = new CodexSource(book('state_7.sqlite', CODEX), () => NOW);
  const all = await source.sessions(0);
  expect(all.map((s) => [s.id, s.title, s.live])).toEqual([['lead', '', 'busy'], ['named', 'Water plan', 'busy']]);
  expect(await source.subagents(all[0]!)).toMatchObject([{ id: 'kid', parentId: null, description: 'Plant check', model: 'gpt-6-luna', finished: false, finishedAt: null }]);
});

records('OpenCode: a helper that asks makes its lead wait for you, and a silent one is not called done', async () => {
  const more = `${OPEN}
    insert into session values ('boss', null, '/shop', 'Paint the wall', 'build', null, ${NOW - 9 * MIN}, ${NOW - 4 * MIN}, null), ('painter', 'boss', '/shop', 'Pick a colour', 'general', null, ${NOW - 8 * MIN}, ${NOW - 4 * MIN}, null),
      ('silent', null, '/shop', 'Water the roses', 'build', null, ${NOW - 90 * MIN}, ${NOW - 30 * MIN}, null), ('broken', null, '/shop', 'Fix the fence', 'build', null, ${NOW - 9 * MIN}, ${NOW - 3 * MIN}, null);
    insert into message values ('m4', 'boss', 1, '{"time":{"created":2}}'), ('m5', 'painter', 1, '{"time":{"created":2}}'), ('m6', 'silent', 1, '{"time":{"created":2}}'), ('m7', 'broken', 1, 'not json');
    insert into part values ('p4', 'm5', 1, '{"type":"tool","tool":"question","state":{"status":"running"}}');`;
  const source = new OpenCodeSource(join(book('opencode.db', more), 'opencode.db'), () => NOW);
  const all = new Map((await source.sessions(NOW - 60 * MIN)).map((s) => [s.id, s]));
  expect(all.get('boss')).toMatchObject({ live: null, needsAnswer: true });
  expect(all.get('silent')).toMatchObject({ live: null, needsAnswer: false, isUnsure: true });
  expect(all.get('broken')).toMatchObject({ live: 'busy' }); // and the others are still here
  expect((await source.subagents(all.get('boss')!))[0]).toMatchObject({ id: 'painter', finished: false, finishedAt: null });
});

records('Codex: a lead that waits for its team is at work, and one that went silent is not called done', async () => {
  const at = (id: string, source: string, ago: number, first = 'x'): string => `('${id}', '/shop', 'My first words', null, '${first}', '${source}', null, null, '', 1, ${seconds(NOW - ago)}, 0)`;
  const helper = (parent: string): string => `{"subagent":{"thread_spawn":{"parent_thread_id":"${parent}","agent_path":"/root/dig"}}}`;
  const sql = `${CODEX} insert into threads values ${[at('boss', 'cli', 40 * MIN), at('digger', helper('boss'), 20 * MIN), at('deep', helper('digger'), 10_000), at('empty', 'cli', MIN, '')].join()};`;
  const source = new CodexSource(book('state_7.sqlite', sql), () => NOW);
  const all = new Map((await source.sessions(NOW - 6 * MIN)).map((s) => [s.id, s]));
  expect(all.get('boss')).toMatchObject({ live: 'busy', lastActiveAt: NOW - 10_000 }); // here only because of its team
  expect(all.get('named')).toMatchObject({ live: 'busy' }); // a helper of its own just moved
  expect(all.get('empty')!.title).toBe(''); // nothing to compare the title with, so it stays where it is
  expect((await source.subagents(all.get('boss')!)).map((h) => [h.id, h.parentId])).toEqual([['deep', 'digger'], ['digger', null]]);
  const older = new CodexSource(book('state_3.sqlite', CODEX.replace('title text, name text', 'title text, nick text')), () => NOW);
  expect((await older.sessions(0)).length).toBe(2); // from before chats had names
});

test('a tool that cannot be read for a moment keeps its people, but not for long', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let isLocked = false;
  const one: AgentSource = { projects: async () => [], subagents: async () => [], talk: async () => null, sessions: async () => { if (isLocked) throw new Error('database is locked'); return [{ id: 'a' } as SessionRecord]; } };
  const none: AgentSource = { ...one, sessions: async () => [] };
  const many = new ManySources({ 'claude-code': none, codex: one, opencode: none }, () => true);
  await many.sessions(0);
  isLocked = true;
  expect(await many.sessions(0)).toHaveLength(1);
  vi.advanceTimersByTime(2 * MIN);
  expect(await many.sessions(0)).toEqual([]);
  vi.useRealTimers();
});

test('a tool that is not here has no agents', async () => {
  for (const source of [new OpenCodeSource('/nowhere/opencode.db'), new CodexSource('/nowhere')]) expect([await source.projects(), await source.sessions(0)]).toEqual([[], []]);
});

test('only tools that are switched on are read, and a broken one does not hide the others', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const one = (id: string): AgentSource => ({
    projects: async () => [{ cwd: '/shop', lastActiveAt: id.length, sessionCount: 1 }], subagents: async () => [], talk: async () => null,
    sessions: async () => [{ id, cwd: '/shop', title: id, summary: '', needsAnswer: false, model: '', live: null, elsewhere: true, lastTool: null, lastActiveAt: 1, startedAt: 1, memoryTokens: null }],
  });
  const broken: AgentSource = { ...one('x'), sessions: async () => { throw new Error('no such column'); }, projects: async () => { throw new Error('no such column'); } };
  const on = new Set(['claude-code', 'codex', 'opencode']);
  const many = new ManySources({ 'claude-code': one('claude'), codex: broken, opencode: one('opencode') }, (t) => on.has(t));
  expect((await many.sessions(0)).map((s) => [s.id, s.tool])).toEqual([['claude', undefined], ['opencode', 'opencode']]);
  expect(await many.projects()).toEqual([{ cwd: '/shop', lastActiveAt: 8, sessionCount: 2 }]);
  expect(error).toHaveBeenCalledTimes(1);
  on.delete('opencode');
  expect((await many.sessions(0)).map((s) => s.id)).toEqual(['claude']);
});

records('OpenCode: work that was stopped, or left behind long ago, is over but not called finished', async () => {
  const DAYS = 24 * 60 * MIN;
  const at = (id: string, ago: number): string => `('${id}', null, '/shop', 'Job', 'build', null, 1, ${NOW - ago}, null)`;
  const more = `${OPEN} insert into session values ${[at('stopped', MIN), at('left', 2 * DAYS), at('old', 2 * DAYS), at('fresh', 1000)].join()};
    insert into message values ('s1', 'stopped', 1, '{"time":{"completed":9},"error":{"name":"MessageAbortedError"}}'), ('s2', 'left', 1, '{"time":{"created":2}}'), ('s3', 'old', 1, '{"time":{"completed":9}}');`;
  const source = new OpenCodeSource(join(book('opencode.db', more), 'opencode.db'), () => NOW);
  const all = new Map((await source.sessions(0)).map((s) => [s.id, s]));
  expect(['stopped', 'left', 'old', 'fresh'].map((id) => [all.get(id)!.live, all.get(id)!.isUnsure])).toEqual([[null, true], [null, true], [null, false], ['busy', false]]);
});

records('OpenCode: a chat you open can be read, without what its tools were given', async () => {
  const id = 'ses_abcdefghijkl';
  const sql = `${OPEN} insert into session values ('${id}', null, '/shop', 'Menu', 'build', '{"id":"big","providerID":"acme"}', 1, 9, null), ('ses_helperhelper', '${id}', '/shop', 'H', 'x', null, 1, 9, null);
    insert into message values ('q1', '${id}', 1, '{"role":"user"}'), ('q2', '${id}', 2, '{"role":"assistant","time":{"completed":3}}');
    insert into part values ('r1', 'q1', 1, '{"type":"text","text":"Write a menu"}'), ('r2', 'q1', 2, '{"type":"text","synthetic":true,"text":"HIDDEN"}'),
      ('r3', 'q2', 1, '{"type":"reasoning","text":"THOUGHTS"}'), ('r4', 'q2', 2, '{"type":"tool","tool":"bash","state":{"input":{"command":"PRIVATE"}}}'), ('r5', 'q2', 3, '{"type":"text","text":"Done. password=hunter22"}');`;
  const source = new OpenCodeSource(join(book('opencode.db', sql), 'opencode.db'), () => NOW);
  const talk = (await source.talk(id))!;
  expect(talk.lines.map((l) => [l.who, l.text.split(' ')[0]])).toEqual([['you', 'Write'], ['did', 'Running'], ['them', 'Done.']]);
  expect(JSON.stringify(talk)).not.toMatch(/HIDDEN|THOUGHTS|PRIVATE|hunter22/);
  expect([talk.isCut, talk.version, await source.talk('ses_helperhelper'), await source.talk('nobody')]).toEqual([false, 9, null, null]);
  expect((await source.sessions(0)).find((s) => s.id === id)).toMatchObject({ company: 'acme', model: 'big' });
});
