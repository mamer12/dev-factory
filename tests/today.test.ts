import { expect, test } from 'vitest';
import type { Agent, Parcel, Routine, Snapshot } from '../shared/types.ts';
import { today } from '../web/src/today.ts';

const NOW = new Date(2026, 5, 10, 14, 0).getTime();
const at = (day: number, hour: number): number => new Date(2026, 5, day, hour).getTime();
const agent = (id: string, startedAt: number, rank: Agent['rank'] = 'lead'): Agent => ({ id, rank, startedAt }) as Agent;
const parcel = (agentId: string, time: number): Parcel => ({ agentId, at: time }) as Parcel;
const routine = (id: string, last: Routine['last']): Routine => ({ id, title: id, last }) as Routine;

test('the day starts at midnight, newest first, and helpers do not count', () => {
  const shop = { agents: [agent('early', at(10, 1)), agent('late', at(10, 9)), agent('yesterday', at(9, 23)), agent('bot', at(10, 9), 'helper')] };
  const snapshot = { departments: [shop], parcels: [parcel('a', at(9, 22)), parcel('b', at(10, 2)), parcel('c', at(10, 11))] } as unknown as Snapshot;
  const { finished, started, slipped } = today(snapshot, [
    routine('fine', { at: at(10, 8), how: 'started', chatId: 'x', note: '' }),
    routine('late', { at: at(10, 8), how: 'missed', chatId: null, note: 'Dev Factory was closed.' }),
    routine('old', { at: at(8, 8), how: 'missed', chatId: null, note: 'Dev Factory was closed.' }),
    routine('new', null),
  ], NOW);
  expect(finished.map((p) => p.agentId)).toEqual(['c', 'b']);
  expect(started.map((s) => s.agent.id)).toEqual(['late', 'early']);
  expect(slipped).toEqual([{ id: 'late', title: 'late', why: 'Dev Factory was closed.' }]);
});
