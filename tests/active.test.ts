import { expect, test } from 'vitest';
import type { Agent, State } from '../shared/types.ts';
import { activeText, isActive } from '../web/src/active.ts';

const agent = (rank: Agent['rank'], state: State): Agent => ({ rank, state }) as Agent;

test('counts sessions and their helpers apart', () => {
  const all = [agent('lead', 'working'), agent('lead', 'waiting_helper'), agent('lead', 'needs_you'), agent('helper', 'working'), agent('member', 'finished')];
  expect(all.filter(isActive)).toHaveLength(3);
  expect(activeText(all)).toBe('2 sessions, 1 helper');
  expect(activeText([agent('lead', 'working')])).toBe('1 session');
});
