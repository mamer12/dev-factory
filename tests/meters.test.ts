import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Options, Query } from '@anthropic-ai/claude-agent-sdk';
import { expect, test, vi } from 'vitest';
import { Meters } from '../server/meters.ts';
import type { Agent } from '../shared/types.ts';
import { columns } from '../web/src/board.ts';

function setUp(limits: unknown, env: NodeJS.ProcessEnv = {}) {
  const started: Options[] = [];
  const close = vi.fn();
  const start = ({ options }: { options: Options }): Query => {
    started.push(options);
    return { close, usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => { if (limits instanceof Error) throw limits; return { rate_limits: limits }; } } as unknown as Query;
  };
  return { meters: new Meters(start as never, env, mkdtempSync(join(tmpdir(), 'diwan-home-'))), started, close };
}

test('tells how much of the plan is used, asks again only after a while, and loads nothing of yours for it', async () => {
  const { meters, started, close } = setUp({ five_hour: { utilization: 40.6, resets_at: '2026-06-10T12:00:00Z' }, seven_day: { utilization: 104, resets_at: null }, seven_day_opus: null });
  const now = Date.now();
  expect(await meters.plan(now)).toEqual({ windows: [{ id: 'hours', percent: 41, resetsAt: Date.UTC(2026, 5, 10, 12) }, { id: 'week', percent: 100, resetsAt: null }] });
  await meters.plan(now + 1000);
  expect(started).toHaveLength(1);
  expect(started[0]).toMatchObject({ persistSession: false, settingSources: [], mcpServers: {}, tools: [] });
  expect(close).toHaveBeenCalledTimes(1);
  await meters.plan(now + 10 * 60_000);
  expect(started).toHaveLength(2);
});

test('shows no meter rather than a wrong one', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(await setUp(null).meters.plan()).toEqual({ windows: [] });
  expect(await setUp({ five_hour: { utilization: null, resets_at: null }, seven_day: null }).meters.plan()).toEqual({ windows: [] });
  const broken = setUp(new Error('changed'));
  expect(await broken.meters.plan()).toEqual({ windows: [] });
  expect(broken.close).toHaveBeenCalled();
  const billed = setUp({ five_hour: { utilization: 5, resets_at: null } }, { ANTHROPIC_API_KEY: 'x' });
  expect(await billed.meters.plan()).toEqual({ windows: [] });
  expect(billed.started).toEqual([]);
  log.mockRestore();
});

test('the whiteboard has everyone in one column, newest first, without the bots', () => {
  const agent = (id: string, state: Agent['state'], lastActiveAt: number, rank: Agent['rank'] = 'lead'): Agent => ({ id, state, lastActiveAt, rank }) as Agent;
  const all = columns([agent('a', 'working', 1), agent('b', 'waiting_helper', 2), agent('c', 'needs_you', 3), agent('d', 'finished', 4), agent('e', 'quiet', 5, 'member'), agent('bot', 'working', 6, 'helper')]);
  expect(all.map((c) => [c.id, c.agents.map((a) => a.id)])).toEqual([['needs', ['c']], ['doing', ['b', 'a']], ['done', ['e', 'd']]]);
});
