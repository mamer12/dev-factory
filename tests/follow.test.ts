import { expect, test } from 'vitest';
import type { Agent, Department, State } from '../shared/types.ts';
import { barOf, lanes } from '../web/src/follow.ts';

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const someone = (id: string, state: State, seen: number, began = seen + 1): Agent => ({
  id, name: id, rank: 'lead', level: 'staff', model: '', role: '', state, doing: '', activity: '', assignedBy: null, startedAt: NOW - began * HOUR, lastActiveAt: NOW - seen * HOUR, helpers: 0, reach: 'copy', memoryTokens: null, repeats: 0,
});
const project = (id: string, ...agents: Agent[]): Department => ({ id, name: id, folderName: id, group: '', kind: '', agents, resting: 0, lastActiveAt: NOW });

test('who needs you comes first, whatever the project, and the longest wait on top', () => {
  const all = lanes({ departments: [project('a', someone('busy', 'working', 0), someone('new', 'needs_you', 1)), project('z', someone('old', 'needs_you', 30))] }, NOW);
  expect(all.map((l) => [l.state, ...l.rows.map((r) => r.agent.id)])).toEqual([['needs_you', 'old', 'new'], ['working', 'busy']]);
});

test('leaves out who has been quiet for longer than the page shows', () => {
  expect(lanes({ departments: [project('a', someone('gone', 'quiet', 13), someone('here', 'quiet', 2))] }, NOW)[0]!.rows.map((r) => r.agent.id)).toEqual(['here']);
});

test('the line of the day stays inside the page', () => {
  expect(barOf({ startedAt: NOW - 6 * HOUR, lastActiveAt: NOW }, NOW)).toEqual({ left: 50, wide: 50 });
  for (const [began, seen] of [[99, 50], [0, 0], [40, 1], [-1, -1]] as const) {
    const { left, wide } = barOf({ startedAt: NOW - began * HOUR, lastActiveAt: NOW - seen * HOUR }, NOW);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(wide).toBeGreaterThan(0);
    expect(left + wide).toBeLessThanOrEqual(100.001);
  }
});
