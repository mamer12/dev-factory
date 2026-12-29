import { expect, test } from 'vitest';
import type { Agent, Handover } from '../shared/types.ts';
import { historyOf, KIND_TEXT, MOST_EVENTS } from '../web/src/history.ts';

const lead: Agent = { id: 'l', name: 'Laith', rank: 'lead', level: 'manager', model: '', role: '', state: 'working', doing: '', activity: '', assignedBy: null, startedAt: 10, lastActiveAt: 90, helpers: 1, reach: 'copy', memoryTokens: null, repeats: 0 };
const helper: Agent = { ...lead, id: 'h', name: 'Rivet', rank: 'helper', level: 'bot', state: 'finished', assignedBy: 'l', startedAt: 20, lastActiveAt: 40 };
const pass = (kind: Handover['kind'], from: Agent, to: Agent, at: number): Handover => ({ id: `${kind}${at}`, departmentId: 'd', kind, from, to, task: 'Find old labels', at });
const passed = [pass('assigned', lead, helper, 20), pass('reported', helper, lead, 40)];

test('tells a lead who got work and what came back, newest first', () => {
  expect(historyOf(lead, { name: 'Teashop' }, passed, [{ at: 30, what: 'Add labels' }]).map((e) => [e.at, e.kind, e.who])).toEqual([[40, 'back', 'Rivet'], [30, 'saved', undefined], [20, 'gave', 'Rivet'], [10, 'began', undefined]]);
});

test('tells a helper who gave the job, and leaves out what others did', () => {
  const other = pass('assigned', lead, { ...helper, id: 'x' }, 25);
  expect(historyOf(helper, { name: 'Teashop' }, [...passed, other]).map((e) => [e.kind, e.who])).toEqual([['ended', undefined], ['got', 'Laith']]);
});

test('a job of one moment still ends after it began', () => {
  expect(historyOf({ ...lead, state: 'finished', startedAt: 10, lastActiveAt: 10 }, { name: 'Teashop' }, []).map((e) => e.kind)).toEqual(['ended', 'began']);
});

test('never says that this agent made a change git only saw in the project', () => {
  expect(KIND_TEXT.saved('Laith')).not.toContain('Laith');
});

test('a very long day keeps its beginning', () => {
  const many = Array.from({ length: 200 }, (_, i) => ({ at: 100 + i, what: `Change ${i}` }));
  const all = historyOf(lead, { name: 'Teashop' }, [], many);
  expect(all).toHaveLength(MOST_EVENTS);
  expect([all[0]!.at, all.at(-1)!.kind]).toEqual([299, 'began']);
});
