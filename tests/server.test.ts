import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { afterEach, expect, test, vi } from 'vitest';
import type { AskEvent, Routine } from '../shared/types.ts';
import { FollowUps } from '../server/followup.ts';
import { ChatTrouble } from '../server/chats.ts';
import { createApp } from '../server/http.ts';
import { PaperDesk } from '../server/papers.ts';
import type { AskTarget, Office } from '../server/office.ts';
import { SetupError } from '../server/setup.ts';

const target = (over: Partial<AskTarget> = {}): AskTarget => ({
  sessionId: 's1', cwd: tmpdir(), model: 'claude-opus-5-6', leadName: 'Omar', helperTask: null, space: 'work', ownBranch: false, otherRuns: ['s0'],
  agent: { id: 's1', name: 'Omar', startedAt: 10, lastActiveAt: 50 } as AskTarget['agent'], ...over,
});

/** Stands in for the SDK: answers every question with "You asked: …". */
function fakeQuery(seen: { options?: Options; asked: string[]; closed: number }, outcome: 'ok' | 'error' = 'ok') {
  return ({ prompt, options }: { prompt: AsyncIterable<SDKUserMessage>; options: Options }): Query => {
    seen.options = options;
    async function* run(): AsyncGenerator<SDKMessage> {
      let total = 0;
      for await (const message of prompt) {
        const text = String(message.message.content);
        seen.asked.push(text);
        total += 0.5;
        if (outcome === 'error') { yield { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['limit reached'] } as unknown as SDKMessage; continue; }
        yield { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: `You asked: ${text}` } } } as unknown as SDKMessage;
        yield { type: 'result', subtype: 'success', is_error: false, result: 'x', total_cost_usd: total, usage: { input_tokens: 5, cache_read_input_tokens: 95 } } as unknown as SDKMessage;
      }
    }
    return Object.assign(run(), { close: () => { seen.closed++; } }) as unknown as Query;
  };
}

const all = async (events: AsyncIterable<AskEvent>): Promise<AskEvent[]> => { const out: AskEvent[] = []; for await (const e of events) out.push(e); return out; };

test('asks a copy that has no tools and is never saved', async () => {
  const seen = { asked: [] as string[], closed: 0 } as { options?: Options; asked: string[]; closed: number };
  const talks = new FollowUps(fakeQuery(seen), {});
  const events = await all(talks.ask(target(), 'How is it going?'));
  expect(events).toEqual([
    { type: 'started', answeredBy: 'Omar', mode: 'copy' }, { type: 'text', text: 'You asked: How is it going?' }, { type: 'done', costUsd: 0.5, tokensRead: 100 },
  ]);
  expect(seen.options).toMatchObject({ resume: 's1', forkSession: true, persistSession: false, tools: [], settingSources: [], strictMcpConfig: true });
  expect((await all(talks.ask(target(), 'And now?'))).at(-1)).toMatchObject({ costUsd: 0.5 });
  expect(seen.asked).toEqual(['How is it going?', 'And now?']);
  talks.closeAll();
  expect(seen.closed).toBe(1);
});

test('a question about a helper goes to its lead, and says so', async () => {
  const seen = { asked: [] as string[], closed: 0 };
  const events = await all(new FollowUps(fakeQuery(seen), {}).ask(target({ helperTask: 'Find the bug' }), 'Done?'));
  expect(events[0]).toEqual({ type: 'started', answeredBy: 'Omar', mode: 'via_lead' });
  expect(seen.asked[0]).toContain('Find the bug');
});

test('refuses to bill the API, and reports a failure instead of inventing an answer', async () => {
  const seen = { asked: [] as string[], closed: 0 };
  expect(await all(new FollowUps(fakeQuery(seen), { ANTHROPIC_API_KEY: 'x' }).ask(target(), 'Hi'))).toMatchObject([{ type: 'error' }]);
  expect(seen.asked).toEqual([]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const failed = await all(new FollowUps(fakeQuery(seen, 'error'), {}).ask(target(), 'Hi'));
  expect(failed.at(-1)).toMatchObject({ type: 'error', message: expect.stringContaining('limit reached') });
  expect(failed.some((e) => e.type === 'text')).toBe(false);
});

test('never sends an agent\'s memory to another provider', async () => {
  const seen = { asked: [] as string[], closed: 0 };
  for (const env of [{ ANTHROPIC_BASE_URL: 'https://proxy.example/v1' }, { ANTHROPIC_BASE_URL: 'https://anthropic.com.evil.example' }, { CLAUDE_CODE_USE_BEDROCK: '1' }]) {
    expect(await all(new FollowUps(fakeQuery(seen), env).ask(target(), 'Hi'))).toMatchObject([{ type: 'error' }]);
  }
  expect(seen.asked).toEqual([]);
  expect((await all(new FollowUps(fakeQuery(seen), { ANTHROPIC_BASE_URL: 'https://api.anthropic.com' }).ask(target(), 'Hi'))).at(-1)).toMatchObject({ type: 'done' });
});

test('answers are redacted before they leave the server', async () => {
  const seen = { asked: [] as string[], closed: 0 };
  const events = await all(new FollowUps(fakeQuery(seen), {}).ask(target(), 'DB_PASSWORD=Hunter2!x in /home/me/app/.env'));
  expect(JSON.stringify(events)).not.toMatch(/Hunter2|\/home/);
});

const cleanUp: (() => void)[] = [];
afterEach(() => { cleanUp.splice(0).forEach((f) => f()); vi.restoreAllMocks(); });

async function serve(done = true) {
  const webRoot = mkdtempSync(join(tmpdir(), 'diwan-web-'));
  writeFileSync(join(webRoot, 'index.html'), '<p>hi</p>');
  const office = { layout: async () => [], snapshot: async (space: string) => ({ space, departments: [], parcels: [] }), target: (space: string, id: string) => (space === 'work' && id === 's1' ? target() : undefined), foldersOf: (space: string, id: string) => (space === 'work' && id === 'shop' ? [] : null), knownFolders: () => [] } as unknown as Office;
  const seen = { asked: [] as string[], closed: 0 };
  const saves: unknown[] = [];
  const mailed: unknown[] = [];
  const setup = {
    create: async (...a: unknown[]) => { mailed.push(['create', ...a]); return 'loyalty-card'; },
    spaces: () => [{ id: 'work', name: 'Work', look: 'tower' as const }], scan: async () => ({ tools: [], projects: [] }), save: (a: unknown) => { saves.push(a); },
    state: () => ({ done, callMe: '', packs: [], tools: ['claude-code' as const], world: { look: 'real' as const, time: 'clock' as const, layout: 'street' as const, view: 'above' as const, mood: 'calm' as const } }),
    folder: async () => { throw new SetupError('There is no folder with that name.'); },
  };
  const filed: unknown[] = [];
  const named: unknown[] = [];
  const thoughts: unknown[] = [];
  const chatted: unknown[] = [];
  const planned: unknown[] = [];
  const chats = {
    list: async (...a: unknown[]) => { chatted.push(a); return []; }, waiting: (space: string) => { chatted.push(['waiting', space]); return []; }, see: async () => { throw new ChatTrouble(404, 'This chat is not here any more.'); }, pulse: () => '', folder: async () => tmpdir(), openBox: async () => ({ folders: [], companies: [] }), beginOpen: async () => 'ses_abcdefghijkl', forgetToolboxes: () => {}, follow: async () => {},
    toolbox: async () => ({ folders: [], skills: [], agents: [], models: [] }), begin: async (...a: unknown[]) => { chatted.push(a); return 'new'; }, say: async (...a: unknown[]) => { chatted.push(a); return { id: 'x', isCopy: false }; },
    home: async (_: string, id: string) => (id === 'shop' ? '/home/someone/shop' : null),
    rearrange: async () => { chatted.push('rearranged'); },
    answer: (...a: unknown[]) => { chatted.push(a); }, noted: (...a: unknown[]) => { chatted.push(a); }, stop: async (...a: unknown[]) => { chatted.push(a); }, keep: async (...a: unknown[]) => { chatted.push(a); },
  };
  const routines = { list: (...a: unknown[]) => { planned.push(a); return []; }, save: async (...a: unknown[]) => { planned.push(a); return {} as Routine; }, act: async (...a: unknown[]) => { planned.push(a); }, follow: () => {} };
  const server = createApp({ office, followUps: new FollowUps(fakeQuery(seen), {}), chats, routines, papers: new PaperDesk(async (space, project) => space === 'work' && project === 'shop', mkdtempSync(join(tmpdir(), 'diwan-home-'))), mail: { look: (space) => { mailed.push(space); return { isFound: true, isOn: false, trouble: '', messages: [], reports: [] }; }, choose: (...x) => { mailed.push(x); }, forget: (ids) => { if (ids.length) mailed.push(['forget', ...ids]); } }, meters: { plan: async () => ({ windows: [{ id: 'week', percent: 84, resetsAt: null }] }) }, shelf: { file: (...a) => { filed.push(a); }, follow: () => {} }, ideas: { room: () => { throw new Error('not here'); }, think: async (...a) => { thoughts.push(a); return { cards: [], costUsd: 0 }; }, mark: (...a) => { thoughts.push(a); }, follow: () => {}, forgetLists: () => {} }, cabinets: { of: async () => ({ tool: 'x', everywhere: [], projects: [] }) }, labels: { project: (...a) => { named.push(a); }, person: (...a) => { named.push(a); }, follow: () => {} }, setup, webRoot });
  await new Promise<void>((ready) => { server.listen(0, '127.0.0.1', ready); });
  cleanUp.push(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address() as AddressInfo;
  const call = (path: string, { method = 'GET', headers = {}, body = '' } = {}) => new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request({ port, host: '127.0.0.1', path, method, headers }, (res) => {
      let text = '';
      res.on('data', (part) => { text += String(part); });
      res.on('end', () => resolve({ status: res.statusCode!, body: text }));
    });
    req.on('error', reject);
    req.end(body);
  });
  return { call, seen, saves, filed, named, thoughts, mailed, chatted, planned };
}

test('answers only this computer', async () => {
  const { call } = await serve();
  expect((await call('/')).body).toBe('<p>hi</p>');
  expect((await call('/', { headers: { host: 'evil.example' } })).status).toBe(403);
  expect((await call('/api/spaces', { headers: { origin: 'https://evil.example' } })).status).toBe(403);
  expect((await call('/..%2f..%2f..%2f..%2fetc/passwd')).status).toBe(404);
  expect((await call('/api/spaces', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' } })).status).toBe(403);
  expect((await call('/api/spaces', { headers: { 'sec-fetch-site': 'same-origin' } })).status).toBe(200);
  expect((await call('/api/live?space=other')).status).toBe(404);
});

test('a question needs the page token, a real agent and some text', async () => {
  const { call, seen } = await serve();
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const ask = (body: unknown, key = token) => call('/api/ask', { method: 'POST', headers: { 'x-office-token': key }, body: JSON.stringify(body) });
  expect((await ask({ space: 'work', agentId: 's1', text: 'Hi' }, 'wrong')).status).toBe(403);
  expect((await ask({ space: 'work', agentId: 's1', text: '  ' })).status).toBe(400);
  expect((await ask({ space: 'work', agentId: 'gone', text: 'Hi' })).status).toBe(404);
  expect((await ask({ space: 'personal', agentId: 's1', text: 'Hi' })).status).toBe(404);
  expect(seen.asked).toEqual([]);
  const good = await ask({ space: 'work', agentId: 's1', text: 'Hi' });
  expect(good.body.trim().split('\n').map((l) => (JSON.parse(l) as AskEvent).type)).toEqual(['started', 'text', 'done']);
});

test('a brief is only given for a project of the space you are in', async () => {
  const { call } = await serve();
  expect(await call('/api/brief?space=work&project=shop')).toMatchObject({ status: 200, body: expect.stringContaining('"changes":[]') });
  expect((await call('/api/brief?space=home&project=shop')).status).toBe(404);
  expect((await call('/api/brief?space=work&project=../../etc')).status).toBe(404);
});

test('a tick on finished work needs the token, a real agent and never reaches into the future', async () => {
  const { call, filed } = await serve();
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const post = (body: unknown, key = token) => call('/api/deliveries', { method: 'POST', headers: { 'x-office-token': key }, body: JSON.stringify(body) });
  const good = { space: 'work', how: 'kept', parcels: [{ agentId: 's1', at: 999 }] };
  expect((await post(good, 'wrong')).status).toBe(403);
  expect((await post({ ...good, how: 'delete' })).status).toBe(400);
  expect((await post({ ...good, space: 'personal' })).status).toBe(404);
  expect(filed).toEqual([]);
  expect((await post(good)).status).toBe(200);
  expect(filed).toEqual([['work', [{ agentId: 's1', at: 50 }], 'kept']]);
  expect((await call('/api/parcel?space=personal&agent=s1')).status).toBe(404);
  expect(await call('/api/parcel?space=work&agent=s1')).toMatchObject({ status: 200, body: expect.stringContaining('"total":0') });
});

test('a name of your own needs the token and something real in this space', async () => {
  const { call, named } = await serve();
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const post = async (body: unknown, key = token) => (await call('/api/names', { method: 'POST', headers: { 'x-office-token': key }, body: JSON.stringify(body) })).status;
  const shop = { space: 'work', what: 'project', id: 'shop', name: ' The shop ', group: '' };
  const omar = { space: 'work', what: 'person', id: 's1', name: 'Boss' };
  expect([await post(shop, 'wrong'), await post({ ...shop, id: 'gone' }), await post({ ...omar, space: 'personal' }), await post({ ...omar, name: 'x'.repeat(25) }), await post({ ...omar, group: 'a' })]).toEqual([403, 404, 404, 400, 400]);
  expect(named).toEqual([]);
  expect([await post(shop), await post(omar)]).toEqual([200, 200]);
  expect(named).toEqual([['work', 'shop', 'The shop', ''], ['work', ['s1', 's0'], 'Boss']]);
});

test('ideas cost something, so they need the token and a real space', async () => {
  const { call, thoughts } = await serve();
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const post = async (path: string, body: unknown, key = token) => (await call(path, { method: 'POST', headers: { 'x-office-token': key }, body: JSON.stringify(body) })).status;
  const ask = { space: 'work', listId: 'l1', thought: '' };
  expect([await post('/api/ideas/think', ask, 'wrong'), await post('/api/ideas/think', { ...ask, thought: 'x'.repeat(1001) }), await post('/api/ideas/mark', { space: '../x', id: 'i', state: 'kept' })]).toEqual([403, 400, 404]);
  expect(thoughts).toEqual([]);
  expect(await post('/api/ideas/think', ask)).toBe(200);
  expect(thoughts).toEqual([['work', 'l1', '']]);
});

test('messages need the page\'s token even to look, and only real spaces are asked about', async () => {
  const { call, mailed } = await serve();
  const token = (JSON.parse((await call('/api/spaces')).body) as { token: string }).token;
  const headers = { 'x-office-token': token };
  expect((await call('/api/mail?space=work')).status).toBe(403);
  expect((await call('/api/mail/choose', { method: 'POST', body: JSON.stringify({ space: 'work', isOn: true }) })).status).toBe(403);
  expect((await call('/api/mail?space=nowhere', { headers })).status).toBe(404);
  expect((await call('/api/mail/choose', { method: 'POST', headers, body: JSON.stringify({ space: 'nowhere', isOn: true }) })).status).toBe(404);
  expect((await call('/api/mail/choose', { method: 'POST', headers, body: JSON.stringify({ space: 'work', isOn: 'yes' }) })).status).toBe(400);
  expect(mailed).toEqual([]);
  expect((await call('/api/mail?space=work', { headers })).status).toBe(200);
  expect((await call('/api/mail/choose', { method: 'POST', headers, body: JSON.stringify({ space: 'work', isOn: true }) })).status).toBe(200);
  expect(mailed).toEqual(['work', ['work', true], 'work']);
});

test('a new project needs the token, a real project to stand next to, and a name', async () => {
  const { call, mailed } = await serve();
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const make = async (over: object, key = token) => (await call('/api/projects/new', { method: 'POST', headers: { 'x-office-token': key }, body: JSON.stringify({ space: 'work', beside: 'shop', name: 'Loyalty card', notes: 'Why', ...over }) })).status;
  expect([await make({}, 'wrong'), await make({ beside: 'nowhere' }), await make({ name: ' ' }), await make({ notes: 'x'.repeat(2001) })]).toEqual([403, 404, 400, 400]);
  expect(mailed).toEqual([]);
  expect(await make({})).toBe(200);
  expect(mailed).toEqual([['create', 'work', '/home/someone/shop', 'Loyalty card', 'Why', expect.any(Array)]]);
});

test('nothing about agents is read before the setup is finished', async () => {
  const { call, seen } = await serve(false);
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  expect((await call('/api/live?space=work')).status).toBe(403);
  expect((await call('/api/brief?space=work&project=shop')).status).toBe(403);
  expect((await call('/api/ask', { method: 'POST', headers: { 'x-office-token': token }, body: JSON.stringify({ space: 'work', agentId: 's1', text: 'Hi' }) })).status).toBe(403);
  expect(seen.asked).toEqual([]);
});

test('the setup needs the page token and only takes answers it knows', async () => {
  const { call, saves } = await serve();
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const post = (path: string, body: unknown, key = token) => call(path, { method: 'POST', headers: { 'x-office-token': key }, body: JSON.stringify(body) });
  const good = { callMe: 'Sam', packs: [], tools: ['claude-code'], world: { look: 'mini', time: 'day', layout: 'street', view: 'above', mood: 'calm' }, spaces: [{ id: 'work', name: 'Work' }], placed: [] };
  for (const path of ['/api/setup', '/api/setup/scan', '/api/setup/folder']) expect((await post(path, good, 'wrong')).status).toBe(403);
  expect((await call('/api/setup/scan')).status).toBe(404);
  expect((await post('/api/setup', { ...good, port: 1 })).status).toBe(400);
  expect((await post('/api/setup', { ...good, spaces: [] })).status).toBe(400);
  expect((await post('/api/setup/folder', { path: '~/nothing' }))).toMatchObject({ status: 400, body: expect.stringContaining('no folder') });
  expect(saves).toEqual([]);
  expect((await post('/api/setup/scan', {})).status).toBe(200);
  expect((await post('/api/setup', good)).status).toBe(200);
  expect(saves).toEqual([good]);
});

test('chats need the page\'s own token and well-formed messages', async () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const say = JSON.stringify({ space: 'work', id, text: ' Hi ', mode: 'ask', model: null });
  const shut = await serve(false);
  expect((await shut.call('/api/chats?space=work&project=shop')).status).toBe(403);
  expect((await shut.call('/api/waiting?space=work')).status).toBe(403);
  expect((await shut.call('/api/plan')).status).toBe(403);
  expect((await shut.call('/api/chats/say', { method: 'POST', body: say })).status).toBe(403);
  const { call, chatted } = await serve();
  expect((await call('/api/chats?space=work&project=shop')).body).toBe('[]');
  expect((await call('/api/waiting?space=work')).body).toBe('[]');
  expect((await call('/api/plan')).body).toContain('84');
  expect((await call('/api/chats/say', { method: 'POST', body: say })).status).toBe(403);
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const post = (path: string, body: unknown) => call(path, { method: 'POST', headers: { 'x-office-token': token }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  expect((await post('/api/chats/say', say)).body).toBe('{"id":"x","isCopy":false}');
  expect(chatted.at(-1)).toEqual(['work', id, { text: 'Hi', mode: 'ask', model: null }]);
  for (const bad of [{ mode: 'bypassPermissions' }, { id: '../x' }, { text: '' }, { model: '--danger' }, { extra: 1 }]) expect((await post('/api/chats/say', { ...(JSON.parse(say) as object), ...bad })).status).toBe(400);
  expect((await post('/api/chats/answer', { space: 'work', id, askId: 'a', how: 'once' })).status).toBe(200);
  expect((await post('/api/chats/stop', { space: 'work', id })).status).toBe(200);
  expect((await post('/api/chats/noted', { space: 'work', id: 'x' })).status).toBe(400);
  expect((await post('/api/chats/keep', { space: 'work', id, pinned: true })).status).toBe(200);
  expect((await post('/api/agents/new', { space: 'work', projectId: 'shop', folderId: 'x' })).status).toBe(400);
  expect((await call(`/api/chat?space=work&id=${id}`)).body).toContain('This chat is not here any more.');
  expect((await call('/api/chat?space=work&id=nope')).status).toBe(404);
  expect((await call('/api/chats/say')).status).toBe(404);
});

test('routines need the setup, the token and a real time', async () => {
  const routine = { title: ' Morning ', text: 'Sum up', when: { type: 'days', days: [1], time: '09:00' }, projectId: 'shop', work: { folderId: 'abcdefabcdef', isTrusted: false, agent: null, model: null, mode: 'look', stopAtUsd: 2 } };
  const shut = await serve(false);
  expect((await shut.call('/api/routines?space=work')).status).toBe(403);
  const { call, planned } = await serve();
  expect((await call('/api/routines?space=work')).body).toBe('[]');
  const save = JSON.stringify({ space: 'work', id: null, routine });
  expect((await call('/api/routines/save', { method: 'POST', body: save })).status).toBe(403);
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const post = (path: string, body: unknown) => call(path, { method: 'POST', headers: { 'x-office-token': token }, body: JSON.stringify(body) });
  expect((await post('/api/routines/save', JSON.parse(save))).status).toBe(200);
  expect(planned.at(-1)).toEqual(['work', null, { ...routine, title: 'Morning' }]);
  for (const bad of [{ title: '' }, { when: { type: 'days', days: [9], time: '09:00' } }, { projectId: null }, { work: { ...routine.work, agent: '--danger' } }]) expect((await post('/api/routines/save', { space: 'work', id: null, routine: { ...routine, ...bad } })).status).toBe(400);
  expect((await post('/api/routines/act', { space: 'work', id: '11111111-2222-4333-8444-555555555555', what: 'pause' })).status).toBe(200);
  expect((await post('/api/routines/act', { space: 'work', id: '11111111-2222-4333-8444-555555555555', what: 'explode' })).status).toBe(400);
});

test('documents come in and go out, and never run anything', async () => {
  const { call } = await serve();
  const { token } = JSON.parse((await call('/api/spaces')).body) as { token: string };
  const add = (query: string, body: string, key = token) => call(`/api/papers?${query}`, { method: 'POST', headers: { 'x-office-token': key }, body });
  expect((await add('space=work&project=shop&name=a.txt', 'Tea', 'wrong')).status).toBe(403);
  expect((await add('space=home&project=shop&name=a.txt', 'Tea')).status).toBe(404);
  const page = JSON.parse((await add('space=work&project=shop&name=page.html', '<script>1</script>')).body) as { id: string };
  expect((await call(`/api/paper?space=work&id=${page.id}`)).body).toContain('<script>');
  expect((await call(`/api/paper/file?space=work&id=${page.id}`)).status).toBe(404);
  const scan = JSON.parse((await add('space=work&project=shop&name=scan.pdf', '%PDF-1.7')).body) as { id: string };
  expect(await call(`/api/paper/file?space=work&id=${scan.id}`)).toMatchObject({ status: 200, body: '%PDF-1.7' });
  expect((await add('space=work&project=shop&name=big.txt', 'x'.repeat(26 * 1024 * 1024)).catch(() => ({ status: 413 }))).status).toBe(413);
  expect((await call('/api/papers/remove', { method: 'POST', headers: { 'x-office-token': token }, body: JSON.stringify({ space: 'work', id: scan.id }) })).status).toBe(200);
  expect(JSON.parse((await call('/api/papers?space=work&project=shop')).body)).toHaveLength(1);
});
