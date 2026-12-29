import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { expect, test } from 'vitest';
import { IdeaDesk, MOST_PER_RUN_USD } from '../server/ideas.ts';
import type { Agent, Brief, Department, Parcel } from '../shared/types.ts';

const NOW = Date.UTC(2026, 11, 23);
const shop = { id: 'shop', name: 'Tea shop', agents: [{ rank: 'lead', state: 'working', doing: 'Painting the door' } as Agent] } as Department;
const parcels = [{ departmentId: 'shop', title: 'Menu printed' }, { departmentId: 'other', title: 'PRIVATE' }] as Parcel[];
const brief = { latest: null, current: '', unsaved: 0, changes: [{ at: 1, what: 'Add biscuits' }] } as Brief;
const idea = { title: 'Sell biscuits', why: 'People like them', basedOn: 'Add biscuits', firstStep: 'Ask password=hunter22', size: 'small' };

function desk(answer: object | Error, folder = mkdtempSync(join(tmpdir(), 'ideas-')), env = {}, before?: () => void) {
  const sent: { prompt: string; options: Options }[] = [];
  const run = async function* (params: { prompt: string; options: Options }): AsyncGenerator<SDKMessage> {
    sent.push(params);
    before?.();
    yield { type: 'system', subtype: 'init', apiKeySource: 'none' } as unknown as SDKMessage;
    if (answer instanceof Error) throw answer;
    yield { type: 'result', subtype: 'success', duration_api_ms: 5, is_error: false, total_cost_usd: 0.02, ...answer } as unknown as SDKMessage;
  };
  return { ideas: new IdeaDesk({ folder, run, env }), sent, folder };
}
const good = { structured_output: { ideas: [idea] } };

test('sends exactly the list that was shown, without any tools', async () => {
  const { ideas, sent, folder } = desk(good);
  const { listId, lines } = ideas.room('work', shop, parcels, brief, NOW);
  expect(lines).toEqual(['Project: Tea shop', 'Going on now: Painting the door', 'Earlier job: Menu printed', 'Saved change: Add biscuits']);
  expect(sent).toEqual([]);
  const { cards } = await ideas.think('work', listId, 'What about\ncake for me@x.com?', NOW);
  expect(sent[0]!.prompt.split('\n')).toEqual([...lines, "The owner's own thought: What about cake for [email]?"]);
  expect(sent[0]!.options).toMatchObject({ tools: [], mcpServers: {}, settingSources: [], persistSession: false, maxBudgetUsd: MOST_PER_RUN_USD });
  expect(cards).toMatchObject([{ title: 'Sell biscuits', projectId: 'shop', state: 'new' }]);
  expect(JSON.stringify(cards)).not.toContain('hunter22');
  expect(ideas.room('work', shop, parcels, brief, NOW)).toMatchObject({ cards, spentUsd: 0.02 });
  expect(ideas.room('personal', shop, parcels, brief, NOW)).toMatchObject({ cards: [], spentUsd: 0 });
  expect(readdirSync(folder).filter((f) => !f.endsWith('.before'))).toEqual(['ideas.work.json']);
});

test('a list belongs to one space and gets old', async () => {
  const { ideas, sent } = desk(good);
  const { listId } = ideas.room('work', shop, [], brief, NOW);
  await expect(ideas.think('personal', listId, '', NOW)).rejects.toMatchObject({ status: 409 });
  await expect(ideas.think('work', listId, '', NOW + 3_600_000)).rejects.toMatchObject({ status: 409 });
  expect(sent).toEqual([]);
});

test('turned down ideas are remembered, and can come back', async () => {
  const { ideas } = desk(good);
  const { cards } = await ideas.think('work', ideas.room('work', shop, [], brief, NOW).listId, '', NOW);
  ideas.mark('work', cards[0]!.id, 'no_thanks', NOW);
  expect(ideas.room('work', shop, [], brief, NOW).lines).toContain('Turned down before: Sell biscuits');
  ideas.mark('work', cards[0]!.id, 'new', NOW);
  expect(ideas.room('work', shop, [], brief, NOW).lines).not.toContain('Turned down before: Sell biscuits');
  expect(() => ideas.mark('personal', cards[0]!.id, 'kept', NOW)).toThrow('gone');
});

test('stops at the monthly limit, counts runs that broke, and starts again next month', async () => {
  const { ideas, sent } = desk(new Error('gone'));
  const go = (at = NOW) => ideas.think('work', ideas.room('work', shop, [], brief, at).listId, '', at);
  for (let i = 0; i < 12; i++) await expect(go()).rejects.toMatchObject({ status: 502 });
  await expect(go()).rejects.toThrow('limit');
  expect(sent).toHaveLength(12);
  await expect(go(Date.UTC(2027, 0, 2))).rejects.toMatchObject({ status: 502 });
});

test('a run is paid in advance, and gives it back when Claude could not be reached', async () => {
  let during = 0;
  const { ideas, folder } = desk(good, undefined, {}, () => { during = (JSON.parse(readFileSync(join(folder, 'ideas.work.json'), 'utf8')) as { spentUsd: number }).spentUsd; });
  await ideas.think('work', ideas.room('work', shop, [], brief, NOW).listId, '', NOW);
  expect(during).toBe(MOST_PER_RUN_USD);
  expect(ideas.room('work', shop, [], brief, NOW).spentUsd).toBeCloseTo(0.02);
  const offline = desk({ is_error: true, duration_api_ms: 0, total_cost_usd: 0 });
  await expect(offline.ideas.think('work', offline.ideas.room('work', shop, [], brief, NOW).listId, '', NOW)).rejects.toThrow('could not be reached');
  expect(offline.ideas.room('work', shop, [], brief, NOW).spentUsd).toBe(0);
});

test('stops when Claude Code itself would bill an API key', async () => {
  const run = async function* (): AsyncGenerator<SDKMessage> {
    yield { type: 'system', subtype: 'init', apiKeySource: 'apiKeyHelper' } as unknown as SDKMessage;
    yield { type: 'result', subtype: 'success', is_error: false, duration_api_ms: 5, total_cost_usd: 0.02, ...good } as unknown as SDKMessage;
  };
  const ideas = new IdeaDesk({ folder: mkdtempSync(join(tmpdir(), 'ideas-')), run, env: {} });
  await expect(ideas.think('work', ideas.room('work', shop, [], brief, NOW).listId, '', NOW)).rejects.toThrow('billed to that key');
  expect(ideas.room('work', shop, [], brief, NOW).spentUsd).toBe(0);
});

test('kept notes stay when the wall is full, and a list is forgotten after the setup changed', async () => {
  const { ideas } = desk({ total_cost_usd: 0.0001, structured_output: { ideas: Array.from({ length: 5 }, () => idea) } });
  const go = () => ideas.think('work', ideas.room('work', shop, [], brief, NOW).listId, '', NOW);
  const first = (await go()).cards[0]!;
  ideas.mark('work', first.id, 'kept', NOW);
  for (let i = 0; i < 62; i++) await go();
  const { cards, listId } = ideas.room('work', shop, [], brief, NOW);
  expect(cards).toHaveLength(301);
  expect(cards.some((c) => c.id === first.id)).toBe(true);
  ideas.forgetLists();
  await expect(ideas.think('work', listId, '', NOW)).rejects.toMatchObject({ status: 409 });
});

test('hidden characters in a commit title never reach the list', () => {
  const { ideas } = desk(good);
  const odd = { ...brief, changes: [{ at: 1, what: `Add tea${String.fromCodePoint(0xe0049, 0xe0047)}\u00ad` }] };
  expect(ideas.room('work', shop, [], odd, NOW).lines.at(-1)).toBe('Saved change: Add tea');
});

test('an answer in another shape gives no card, and other billing is refused', async () => {
  const odd = desk({ structured_output: { ideas: 'none' } });
  await expect(odd.ideas.think('work', odd.ideas.room('work', shop, [], brief, NOW).listId, '', NOW)).rejects.toMatchObject({ status: 502 });
  const billed = desk(good, undefined, { ANTHROPIC_API_KEY: 'x' });
  const room = billed.ideas.room('work', shop, [], brief, NOW);
  expect(room.blocked).toContain('ANTHROPIC_API_KEY');
  await expect(billed.ideas.think('work', room.listId, '', NOW)).rejects.toMatchObject({ status: 400 });
});

test('notes go along when a project moves, and what was spent stays', async () => {
  const { ideas } = desk(good);
  const { cards } = await ideas.think('work', ideas.room('work', shop, [], brief, NOW).listId, '', NOW);
  ideas.follow([{ from: { space: 'work', projectId: 'shop' }, to: { space: 'home', projectId: 'store' } }]);
  expect(ideas.room('work', shop, [], brief, NOW)).toMatchObject({ cards: [], spentUsd: 0.02 });
  expect(ideas.room('home', { ...shop, id: 'store' }, [], brief, NOW)).toMatchObject({ cards: [{ id: cards[0]!.id, projectId: 'store' }], spentUsd: 0 });
});
