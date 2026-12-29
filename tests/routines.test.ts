import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ChatTrouble } from '../server/chats.ts';
import { isTheOne } from '../server/only-one.ts';
import { Draft, RoutineDesk } from '../server/routines.ts';
import type { RoutineDraft } from '../shared/types.ts';
import { nextTime, sayTime, sayWhen } from '../shared/when.ts';

const at = (day: number, hour: number, minute = 0): number => new Date(2026, 5, day, hour, minute).getTime(); // 1 June 2026 is a Monday
const HOUR = 3_600_000;

test('finds the next time, also across a week', () => {
  const mornings = { type: 'days', days: [1, 3], time: '09:00' } as const;
  expect(nextTime({ ...mornings, days: [1, 3] }, at(1, 8))).toBe(at(1, 9));
  expect(nextTime({ ...mornings, days: [1, 3] }, at(1, 9))).toBe(at(3, 9));
  expect(nextTime({ ...mornings, days: [1] }, at(1, 10))).toBe(at(8, 9));
  expect(nextTime({ type: 'hours', every: 3 }, at(1, 8))).toBe(at(1, 11));
  expect(nextTime({ type: 'once', at: at(1, 8) }, at(1, 8))).toBeNull();
});

test('says times the way people do', () => {
  expect(sayWhen({ type: 'days', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' })).toBe('Every day at 09:00');
  expect(sayWhen({ type: 'days', days: [4, 0, 1, 2, 3], time: '08:30' })).toBe('Sunday to Thursday at 08:30');
  expect(sayWhen({ type: 'days', days: [1, 5], time: '08:30' })).toBe('Monday and Friday at 08:30');
  expect(sayWhen({ type: 'days', days: [5], time: '08:30' })).toBe('Every Friday at 08:30');
  expect(sayWhen({ type: 'hours', every: 1 })).toBe('Every hour');
  expect(sayWhen({ type: 'once', at: at(2, 7) }, at(1, 20))).toBe('Once, tomorrow at 07:00');
  expect(sayTime(at(9, 7), at(1, 20))).toBe('Tue 9 Jun at 07:00');
});

const work = { folderId: 'abcdefabcdef', isTrusted: false, agent: null, model: null, mode: 'look', stopAtUsd: 2 } as const;
const job: RoutineDraft = { title: 'Morning summary', text: 'Sum up', when: { type: 'days', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' }, projectId: 'shop', work: { ...work } };
const reminder: RoutineDraft = { title: 'Call the baker', text: '', when: { type: 'once', at: at(1, 12) }, projectId: null, work: null };

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

function setUp(begin = vi.fn(async () => 'chat-1')) {
  const clock = { now: at(1, 8) };
  const busy = new Set<string>();
  const folder = mkdtempSync(join(tmpdir(), 'diwan-routines-'));
  const chats = { begin, isBusy: (id: string) => busy.has(id), folder: async (space: string, project: string) => { if (space !== 'work' || project !== 'shop') throw new ChatTrouble(404, 'No such project here.'); return '/shop'; } };
  const make = () => new RoutineDesk({ chats, spaces: () => ['work', 'home'], folder, now: () => clock.now });
  return { desk: make(), again: make, clock, begin, busy, chats, folder };
}

test('starts work at its time, once, with its own limit', async () => {
  const { desk, clock, begin } = setUp();
  await desk.save('work', null, job);
  await desk.look();
  expect(begin).not.toHaveBeenCalled();
  clock.now = at(1, 9, 1);
  await Promise.all([desk.look(), desk.look()]);
  await desk.look();
  expect(begin).toHaveBeenCalledTimes(1);
  expect(begin).toHaveBeenCalledWith('work', { projectId: 'shop', text: 'Sum up', title: 'Morning summary', isAlone: true, ...work });
  expect(desk.list('work')[0]).toMatchObject({ nextAt: at(2, 9), last: { how: 'started', chatId: 'chat-1' } });
});

test('skips work that is far too late, and says why', async () => {
  const { desk, again, clock, begin } = setUp();
  await desk.save('work', null, job);
  clock.now = at(3, 20);
  const later = again();
  await later.look();
  expect(begin).not.toHaveBeenCalled();
  expect(later.list('work')[0]).toMatchObject({ nextAt: at(4, 9), last: { how: 'missed', at: at(1, 9), note: 'Dev Factory was closed at that time.' } });
});

test('waits for a free place, and never runs beside its own last run', async () => {
  const full = new ChatTrouble(429, 'full');
  const { desk, clock, begin, busy } = setUp(vi.fn(async () => 'chat-1').mockRejectedValueOnce(full));
  await desk.save('work', null, { ...job, when: { type: 'hours', every: 1 } });
  clock.now += HOUR;
  await desk.look();
  expect(desk.list('work')[0]).toMatchObject({ nextAt: at(1, 9), isOn: true, last: { how: 'failed' } });
  await desk.look();
  expect(desk.list('work')[0]).toMatchObject({ last: { how: 'started' } });
  busy.add('chat-1');
  clock.now += 2 * HOUR;
  await desk.look();
  expect(begin).toHaveBeenCalledTimes(2);
  clock.now += 0.5 * HOUR;
  await expect(desk.act('work', desk.list('work')[0]!.id, 'run')).rejects.toMatchObject({ status: 409 });
});

test('a start that fails is written down and the next time still comes', async () => {
  const { desk, clock } = setUp(vi.fn(async () => { throw new Error('/secret/path'); }));
  await desk.save('work', null, job);
  clock.now = at(1, 9);
  await desk.look();
  expect(desk.list('work')[0]).toMatchObject({ isOn: true, nextAt: at(2, 9), last: { how: 'failed', note: 'It could not start. The details are in the terminal.' } });
});

test('a reminder rings even when it is late, can wait an hour, and is put away', async () => {
  const { desk, clock, begin } = setUp();
  const { id } = await desk.save('home', null, reminder);
  clock.now = at(2, 9);
  await desk.look();
  expect(desk.list('home')[0]).toMatchObject({ ringing: at(1, 12), isOn: false, nextAt: null });
  await desk.act('home', id, 'later');
  expect(desk.list('home')[0]).toMatchObject({ ringing: null, nextAt: at(2, 10) });
  clock.now = at(2, 10);
  await desk.look();
  await desk.act('home', id, 'done');
  expect(desk.list('home')[0]).toMatchObject({ ringing: null, isOn: false });
  expect(begin).not.toHaveBeenCalled();
  await expect(desk.act('home', id, 'resume')).rejects.toMatchObject({ status: 400 });
});

test('pauses, goes on, changes, runs now and goes away', async () => {
  const { desk, clock, begin } = setUp();
  const { id } = await desk.save('work', null, job);
  await desk.act('work', id, 'pause');
  clock.now = at(1, 9);
  await desk.look();
  expect(begin).not.toHaveBeenCalled();
  await desk.act('work', id, 'resume');
  await desk.act('work', id, 'run');
  expect(desk.list('work')[0]).toMatchObject({ nextAt: at(2, 9), last: { chatId: 'chat-1' } });
  await desk.save('work', id, { ...job, title: 'Evening summary' });
  expect(desk.list('work').map((r) => [r.title, r.last?.chatId])).toEqual([['Evening summary', 'chat-1']]);
  await desk.act('work', id, 'remove');
  expect(desk.list('work')).toEqual([]);
});

test('spaces stay apart, and nonsense is turned away', async () => {
  const { desk } = setUp();
  const { id } = await desk.save('work', null, job);
  expect(desk.list('home')).toEqual([]);
  await expect(desk.act('home', id, 'remove')).rejects.toMatchObject({ status: 404 });
  await expect(desk.save('home', null, job)).rejects.toMatchObject({ status: 404 });
  expect(() => desk.list('../work')).toThrow('No such space.');
  await expect(desk.save('work', null, { ...reminder, when: { type: 'once', at: at(1, 7) } })).rejects.toMatchObject({ status: 400 });
  for (const bad of [{ ...job, projectId: null }, { ...job, text: ' ' }, { ...job, when: { type: 'days', days: [], time: '09:00' } }, { ...job, when: { type: 'days', days: [1], time: '24:00' } }, { ...job, when: { type: 'hours', every: 0 } }, { ...job, work: { ...work, stopAtUsd: 500 } }, { ...job, work: { ...work, mode: 'bypass' } }]) expect(Draft.safeParse(bad).success).toBe(false);
});

test('one that is removed, or paused, while another one starts does not start', async () => {
  let release = (): void => {};
  const { desk, clock, begin } = setUp(vi.fn(() => new Promise<string>((done) => { release = () => done('chat-1'); })));
  await desk.save('work', null, job);
  const { id } = await desk.save('work', null, { ...job, title: 'Second' });
  clock.now = at(1, 9);
  const looking = desk.look();
  await vi.waitFor(() => { expect(begin).toHaveBeenCalledTimes(1); });
  await expect(desk.act('work', desk.list('work').find((r) => r.id !== id)!.id, 'run')).rejects.toMatchObject({ status: 409 });
  await desk.act('work', id, 'remove');
  release();
  await looking;
  expect(begin).toHaveBeenCalledTimes(1);
});

test('a pause during a start that found no place stays a pause', async () => {
  let refuse = (): void => {};
  const { desk, clock, begin } = setUp(vi.fn(() => new Promise<string>((_, no) => { refuse = () => no(new ChatTrouble(429, 'full')); })));
  const { id } = await desk.save('work', null, job);
  clock.now = at(1, 9);
  const looking = desk.look();
  await vi.waitFor(() => { expect(begin).toHaveBeenCalled(); });
  await desk.act('work', id, 'pause');
  refuse();
  await looking;
  expect(desk.list('work')[0]).toMatchObject({ isOn: false, nextAt: null });
});

test('only one copy of the app starts routines, until it is gone', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'diwan-lock-')), 'routines.lock');
  expect(isTheOne(path)).toBe(true);
  expect(isTheOne(path)).toBe(true);
  expect(isTheOne(path, process.ppid)).toBe(false);
  writeFileSync(path, '999999999 1');
  expect(isTheOne(path)).toBe(true);
  expect(readFileSync(path, 'utf8')).toContain(String(process.pid));
});

test('with the app open twice, a routine removed in one is gone in the other', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'diwan-home-'));
  let now = new Date(2027, 0, 1, 12).getTime();
  const begin = vi.fn(async () => 'chat');
  const parts = { folder, spaces: () => ['work'], now: () => now, chats: { begin, folder: async () => '/x', isBusy: () => false } };
  const [first, second] = [new RoutineDesk(parts as never), new RoutineDesk(parts as never)];
  const made = await first.save('work', null, { title: 'Stock', text: 'Count it', when: { type: 'hours', every: 1 }, projectId: 'shop', work: { folderId: 'a'.repeat(12), isTrusted: true, agent: null, model: null, mode: 'look', stopAtUsd: 1 } } as never);
  expect(second.list('work')).toHaveLength(1);
  await second.act('work', made.id, 'remove');
  now += 3_600_000;
  await first.look();
  expect(begin).not.toHaveBeenCalled();
  expect(first.list('work')).toEqual([]);
});

test('a project that moves while its routine starts still knows the chat it began', async () => {
  const { desk, clock, begin } = setUp();
  await desk.save('work', null, { title: 'Sum up', text: 'Sum up', when: { type: 'hours', every: 2 }, projectId: 'shop', work });
  begin.mockImplementationOnce(async () => { desk.follow([{ from: { space: 'work', projectId: 'shop' }, to: { space: 'home', projectId: 'shop' } }]); return 'chat-9'; });
  clock.now += 3 * 3_600_000;
  await desk.look();
  expect([desk.list('work'), desk.list('home')[0]?.last?.chatId]).toEqual([[], 'chat-9']);
});

test('gives work to the whole team, within the limit, and never to one who may only look', async () => {
  const { desk, again, clock, begin } = setUp();
  const team = { ...work, mode: 'ask' as const, stopAtUsd: 5, team: ['baker'] };
  expect(Draft.safeParse({ ...job, work: team }).success).toBe(true);
  expect(Draft.safeParse({ ...job, work: { ...team, mode: 'look' } }).success).toBe(false);
  expect(Draft.safeParse({ ...job, work: { ...team, agent: 'baker' } }).success).toBe(false);
  await desk.save('work', null, { ...job, work: team });
  clock.now = at(1, 9);
  await again().look();
  expect(begin).toHaveBeenCalledWith('work', expect.objectContaining({ text: 'Sum up', mode: 'ask', isAlone: true, team: { members: ['baker'], stopAtUsd: 5 } }));
});
