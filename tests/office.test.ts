import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { parseConfig, placeFor } from '../server/config.ts';
import { Office, foldRepeats } from '../server/office.ts';
import { NameBook } from '../server/people.ts';
import { activityName, clean, hideSecrets, RedactedStream, modelName, roleName } from '../shared/text.ts';
import { fakeHome, MINUTE, NOW, said, SECOND, SESSION } from './fixture.ts';

const HOUR = 60 * MINUTE;
const config = parseConfig({
  spaces: [
    { id: 'work', name: 'Work', look: 'tower', departments: [{ name: 'Shop', kind: 'shop', folders: ['/work/shop*', '~/odd one'] }], everythingElseIn: ['/work'] },
    { id: 'personal', name: 'Personal', look: 'courtyard', departments: [], everythingElseIn: ['/home/me'] },
  ],
  memberRoles: ['team:builder'],
  people: { known: { name: 'Omar', role: 'Payments' } },
});
const office = (home: ReturnType<typeof fakeHome>) => new Office(home.source(), config, new NameBook(null));

test('puts folders in the right space, including worktrees and exceptions', () => {
  expect(placeFor(config, '/work/shop-api/.claude/worktrees/x')).toMatchObject({ spaceId: 'work', departmentId: 'shop' });
  expect(placeFor(config, '/work/depot-kb/deep')).toMatchObject({ spaceId: 'work', departmentId: 'depot-kb', name: 'Depot kb' });
  expect(placeFor(config, '/home/me/garden')).toMatchObject({ spaceId: 'personal' });
  expect(placeFor(config, `${homedir()}/odd one`)).toMatchObject({ departmentId: 'shop' });
  expect(placeFor(config, '/work')).toBeNull();
  expect(placeFor(config, '/workshop/x')).toBeNull();
});

test('explains a mistake in the config file', () => {
  expect(() => parseConfig({ spaces: [{ id: 'Work Space', name: 'x', look: 'castle' }] })).toThrow(/offices.json has a mistake/);
});

test('never mixes spaces: the other space is only a separate request', async () => {
  const home = fakeHome();
  home.session('/work/shop', [said('claude-opus-5-6')], { at: NOW });
  home.session('/home/me/diary', [said('claude-opus-5-6'), { type: 'ai-title', aiTitle: 'Private diary' }], { id: SESSION.replace('1', '2'), at: NOW });
  home.session('/elsewhere/x', [said('claude-opus-5-6')], { id: SESSION.replace('1', '3'), at: NOW });
  const work = (await office(home).snapshot('work', NOW))!;
  expect(work.departments.map((d) => d.name)).toEqual(['Shop']);
  expect(JSON.stringify(work)).not.toMatch(/diary/i);
  expect(work.unsorted).toBe(1);
  expect(await office(home).snapshot('nowhere', NOW)).toBeNull();
});

test('shows lead, member and helper with states and hand-overs', async () => {
  const home = fakeHome();
  home.session('/work/shop', [said('claude-opus-5-6', 'Agent')], { at: NOW - 2 * MINUTE });
  home.running(5, { sessionId: SESSION, status: 'busy', cwd: '/work/shop' });
  home.helper('/work/shop', 'known', { agentType: 'general-purpose', description: 'Payments lane' }, { at: NOW - 2 * MINUTE });
  home.helper('/work/shop', 'kid', { agentType: 'Explore', description: 'Find the bug', parentAgentId: 'known' }, { at: NOW - SECOND, rows: [said('claude-haiku-5-5', 'Grep')] });
  home.helper('/work/shop', 'old', { agentType: 'Explore', description: 'Done long ago', finished: true }, { at: NOW - HOUR });
  const [shop] = (await office(home).snapshot('work', NOW))!.departments;
  const byId = Object.fromEntries(shop!.agents.map((a) => [a.id, a]));
  expect(byId[SESSION]).toMatchObject({ rank: 'lead', level: 'manager', state: 'waiting_helper', model: 'Opus 5.6', helpers: 1, reach: 'copy' });
  expect(byId.known).toMatchObject({ rank: 'member', level: 'team_lead', name: 'Omar', role: 'Payments', state: 'waiting_helper', assignedBy: SESSION });
  expect(byId.kid).toMatchObject({ rank: 'helper', level: 'bot', state: 'working', activity: 'Searching the code', assignedBy: 'known', reach: 'via_lead' });
  expect(byId.old).toBeUndefined();
  const { handovers } = (await office(home).snapshot('work', NOW))!;
  expect(handovers.find((h) => h.id === 'old:reported')).toMatchObject({ kind: 'reported', to: { id: SESSION }, task: 'Done long ago' });
});

test('everyone goes to tea when their session closes', async () => {
  const home = fakeHome();
  home.session('/work/shop', [said('claude-opus-5-6')], { at: NOW - 5 * MINUTE });
  home.helper('/work/shop', 'known', { description: 'Payments' }, { at: NOW - 5 * MINUTE });
  const [shop] = (await office(home).snapshot('work', NOW))!.departments;
  expect(shop!.agents.map((a) => a.state)).toEqual(['finished', 'finished']);
});

test('a parent loop in the files does not hang the office', async () => {
  const home = fakeHome();
  home.session('/work/shop', [said('claude-opus-5-6')], { at: NOW });
  home.running(6, { sessionId: SESSION, status: 'idle', cwd: '/work/shop' });
  home.helper('/work/shop', 'a', { parentAgentId: 'b' }, { at: NOW - 2 * HOUR });
  home.helper('/work/shop', 'b', { parentAgentId: 'a' }, { at: NOW - 2 * HOUR });
  expect((await office(home).snapshot('work', NOW))!.departments).toHaveLength(1);
});

test('folds a repeating scheduled task into one person', async () => {
  const home = fakeHome();
  for (let i = 1; i <= 3; i++) home.session('/work/shop', [said('claude-opus-5-6'), { type: 'ai-title', aiTitle: 'Nightly check' }], { id: SESSION.replace('1', String(i)), at: NOW - i * MINUTE });
  const folded = foldRepeats(await home.source().sessions(0));
  expect(folded).toHaveLength(1);
  expect(folded[0]).toMatchObject({ repeats: 3, session: { lastActiveAt: NOW - MINUTE } });
});

test('cleans untrusted text', () => {
  expect(clean('mail bob@example.com or +964 780 123 4567')).toBe('mail [email] or [number]');
  expect(clean('see /home/me/.ssh/id_rsa and https://x.io/a?b')).toBe('see a file and a link');
  expect(clean('key sk-ant-REDACTED')).toBe('key [secret]');
  expect(clean('password: hunter2')).toBe('password [hidden]');
  expect(clean('<img src=x onerror=alert(1)>\u202egnp')).not.toMatch(/[<>\u202e]/);
  expect(clean('درب جاهز')).toBe('درب جاهز');
  for (const text of ['password *: hunter22', 'my pwd <is> hunter22!', '**bold** _x_ `sk-ant-abcdefgh1234`']) { expect(clean(clean(text))).toBe(clean(text)); expect(clean(text)).not.toMatch(/hunter22|abcdefgh/); }
  expect(clean('john.doe@exam\u00adple.com sk-abcd\u200befghijklmnop')).toBe('[email] [secret]');
  expect(clean('word '.repeat(100), 40).length).toBeLessThanOrEqual(40);
  expect(clean({})).toBe('');
});

test('turns internal names into human ones', () => {
  expect(modelName('claude-opus-5-6')).toBe('Opus 5.6');
  expect(modelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
  expect(modelName('claude-opus-5-6[1m]')).toBe('Opus 5.6');
  expect(modelName('sonnet')).toBe('Sonnet');
  expect(modelName('<synthetic>')).toBe('');
  expect(roleName('shop-team:backend-principal')).toBe('Backend principal');
  expect(activityName('mcp__plugin_x__ask_model')).toBe('Asking another AI model');
  expect(activityName(null)).toBe('Thinking');
});

test('names are stable and never repeat inside a department', () => {
  const book = new NameBook(null);
  const first = book.nameFor('agent-1', 'person', new Set());
  expect(book.nameFor('agent-1', 'person', new Set())).toBe(first);
  expect(book.nameFor('agent-1', 'person', new Set([first]))).not.toBe(first);
});

test.each([
  'DB_PASSWORD=Hunter2!x', 'client_secret=Hunter2abc', '{"password": "Hunter2 with spaces"}', 'the password is Hunter2!x', 'Authorization: Bearer Hunter2.def456.ghi',
  'postgres://admin:Hunter2@localhost/prod', 'curl -u admin:Hunter2 x', 'mysql -u root -pHunter2', 'github_pat_Hunter2Hunter2Hunter2', '-----BEGIN PRIVATE KEY-----\nHunter2\n-----END PRIVATE KEY-----',
  'C:\\Users\\Hunter2\\x.txt', '/home/x/My Clients/Hunter2.csv',
])('hides what is private in: %s', (text) => { expect(clean(text)).not.toContain('Hunter2'); });

test('hides phone numbers in any digits, but keeps dates and plain words', () => {
  expect(clean('call 0770.123.4567 or ٠٧٧٠ ١٢٣ ٤٥٦٧')).toBe('call [number] or [number]');
  expect(clean('Launch on 2026-12-23, sketchbook and tokens: fine')).toBe('Launch on 2026-12-23, sketchbook and tokens: fine');
});

test('streamed text is redacted even when a secret arrives in pieces', () => {
  const stream = new RedactedStream();
  const out = ['Done. The key is sk-an', 't-abcdefgh', '12345678. Next', ' step?'].map((p) => stream.push(p)).join('') + stream.end();
  expect(out).toContain('Done. ');
  expect(out).toContain('Next step?');
  expect(out).not.toMatch(/abcdefgh|12345678/);
});

test('streamed text never lets go of half a secret', () => {
  const shown = (whole: string, size = 7): string => { const stream = new RedactedStream(hideSecrets); let out = ''; for (let i = 0; i < whole.length; i += size) out += stream.push(whole.slice(i, i + size)); return out; };
  const key = `Here it is:\n-----BEGIN RSA PRIVATE KEY-----\n${'MIIEowIBAAKC\n'.repeat(20)}-----END RSA PRIVATE KEY-----\nDone.\n`;
  expect(shown(key)).toBe('Here it is:\n[secret]\nDone.\n');
  expect(shown(key.slice(0, 200))).toBe('Here it is:\n');
  expect(shown(`${'word '.repeat(500)}ghp_abcdefghijklmnop1234 and more`)).not.toMatch(/ghp_/);
  expect(shown('Use password="correct horse. battery staple" now.\n')).toBe('Use password [hidden] now.\n');
  expect(shown('The password:\nhunter22\n\nThat was it.\n')).not.toContain('hunter22');
  expect(shown('password:\n"correct. horse battery"\nFine.\n')).not.toMatch(/horse|battery/);
  expect(shown('Authorization:\nBasic. dXNlcjpwYXNz\n')).not.toContain('dXNl');
  expect(shown('One sentence. And another one. ')).toBe('One sentence. And another one. ');
});

test('choices that change during a look around count at once', async () => {
  const home = fakeHome();
  home.session('/work/shop', [said('claude-opus-5-6')], { at: NOW });
  const o = office(home);
  const looking = o.snapshot('work', NOW);
  o.use(parseConfig({ spaces: [{ id: 'work', name: 'Work', look: 'tower' }], hide: ['/work'] }));
  expect((await looking)!.departments).toEqual([]);
  expect(o.target('work', SESSION)).toBeUndefined();
});

test('copies of one repository in two spaces keep to their own branch', async () => {
  const home = fakeHome();
  const [main, copy] = [join(home.root, 'work/shop'), join(home.root, 'mine/shop-copy')];
  mkdirSync(join(main, '.git/worktrees/shop-copy'), { recursive: true });
  mkdirSync(copy, { recursive: true });
  writeFileSync(join(copy, '.git'), `gitdir: ${join(main, '.git/worktrees/shop-copy')}`);
  home.session(copy, [said('claude-opus-5-6')], { at: NOW });
  const o = new Office(home.source(), parseConfig({ spaces: [
    { id: 'work', name: 'Work', look: 'tower', everythingElseIn: [join(home.root, 'work')] },
    { id: 'mine', name: 'Mine', look: 'tower', everythingElseIn: [join(home.root, 'mine')] },
  ] }), new NameBook(null));
  await o.snapshot('work', NOW);
  await o.snapshot('mine', NOW);
  expect(o.foldersOf('work', 'shop')).toEqual([{ path: main, ownBranch: true }]);
  expect(o.foldersOf('mine', 'shop-copy')).toEqual([{ path: copy, ownBranch: true }]);
  expect(o.target('mine', SESSION)?.ownBranch).toBe(true);
});
