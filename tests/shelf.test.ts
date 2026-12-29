import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { parseConfig } from '../server/config.ts';
import { Office } from '../server/office.ts';
import { NameBook } from '../server/people.ts';
import { Shelf } from '../server/shelf.ts';
import type { Filed, Parcel, Snapshot } from '../shared/types.ts';
import { greeting } from '../web/src/greeting.ts';
import { shelves } from '../web/src/parcels.ts';
import { fakeHome, MINUTE, NOW, said, SESSION } from './fixture.ts';

const place = (): string => mkdtempSync(join(tmpdir(), 'shelf-'));

test('a parcel stays filed until there is newer work, and spaces do not share ticks', () => {
  const folder = place();
  const shelf = new Shelf(folder);
  shelf.file('work', [{ agentId: 'a', at: 100 }, { agentId: 'b', at: 100 }], 'kept', 200);
  shelf.file('work', [{ agentId: 'b', at: 100 }], 'sent_back', 200);
  const again = new Shelf(folder);
  expect([again.filed('work', 'a', 100), again.filed('work', 'b', 100), again.filed('work', 'a', 101), again.filed('personal', 'a', 100)]).toEqual(['kept', 'sent_back', null, null]);
  again.file('work', [{ agentId: 'a', at: 100 }], null, 200);
  expect(again.filed('work', 'a', 100)).toBeNull();
  expect(again.filed('work', 'b', 100)).toBe('sent_back');
  expect(statSync(join(folder, 'deliveries.work.json')).mode & 0o077).toBe(0);
});

test('a damaged file brings every parcel back and is kept', () => {
  const folder = place();
  writeFileSync(join(folder, 'deliveries.work.json'), '{ broken');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const shelf = new Shelf(folder);
  expect(shelf.filed('work', 'a', 1)).toBeNull();
  shelf.file('work', [{ agentId: 'a', at: 1 }], 'kept', 2);
  shelf.file('work', [{ agentId: 'b', at: 1 }], 'kept', 2);
  const aside = readdirSync(folder).find((f) => f.endsWith('.damaged'))!;
  expect(readFileSync(join(folder, aside), 'utf8')).toBe('{ broken');
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
});

const config = parseConfig({ spaces: [{ id: 'work', name: 'Work', look: 'tower', everythingElseIn: ['/work'] }] });

test('only finished work of a lead becomes a parcel, with the helpers counted inside', async () => {
  const home = fakeHome();
  const [done, busy] = [SESSION, SESSION.replace('1', '2')];
  home.session('/work/shop', [said('claude-opus-5-6'), { type: 'ai-title', aiTitle: 'Fix the till' }], { id: done, at: NOW - 9 * MINUTE });
  home.helper('/work/shop', 'kid', { agentType: 'Explore', description: 'Look', finished: true }, { at: NOW - 10 * MINUTE, session: done });
  home.session('/work/shop', [said('claude-opus-5-6', 'Bash'), { type: 'ai-title', aiTitle: 'Still at it' }], { id: busy, at: NOW });
  home.running(7, { sessionId: busy, status: 'busy', cwd: '/work/shop' });
  const office = new Office(home.source(), config, new NameBook(null), { filed: (_, id) => (id === done ? 'kept' : null) });
  const { parcels } = (await office.snapshot('work', NOW))!;
  expect(parcels).toMatchObject([{ agentId: done, title: 'Fix the till', helpers: 1, filed: 'kept', departmentId: 'shop' }]);
  expect(parcels).toHaveLength(1);
});

test('work that lay around for days is kept apart and does not count as new', () => {
  const day = 24 * 60 * MINUTE;
  const parcel = (at: number, filed: Filed = null) => ({ at, filed }) as Parcel;
  const { fresh, older, filed } = shelves([parcel(NOW - day), parcel(NOW - 4 * day), parcel(NOW - 5 * day, 'kept')], NOW);
  expect([fresh.length, older.length, filed.length]).toEqual([1, 1, 1]);
});

test('the receptionist only says what the files say', () => {
  const agent = (name: string, state: string) => ({ name, state, rank: 'lead' });
  const seen = (agents: unknown[], parcels: unknown[] = []) => ({ departments: [{ agents }], parcels }) as unknown as Snapshot;
  expect(greeting(seen([agent('Lina', 'needs_you')], [{ filed: null, at: Date.now() }]), 'Sam', 9)).toBe('Good morning, Sam. Lina needs you. 1 finished job is on the shelf.');
  expect(greeting(seen([agent('A', 'needs_you'), agent('B', 'needs_you'), agent('C', 'working')], [{ filed: 'kept' }]), '', 15)).toBe('Good afternoon. 2 people need you. One person is working.');
  expect(greeting(seen([]), '', 2)).toBe('Good evening. Nobody needs you right now. It is quiet in here.');
});
