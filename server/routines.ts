/** Reminders for you, and work that agents do at set times. Only while Dev Factory is open. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { MOST_MEMBERS } from '../shared/goal.ts';
import { nextTime } from '../shared/when.ts';
import type { Routine, RoutineDraft } from '../shared/types.ts';
import { type ChatDesk, ChatTrouble, LONGEST_TITLE, MAX_MESSAGE } from './chats.ts';
import { SpaceFile } from './keep.ts';
import type { Move } from './moves.ts';

const LOOK_MS = 15_000;
/** Work that is later than this is skipped, so opening the app in the evening does not start the whole day at once. */
const TOO_LATE_MS = 3_600_000;
const LATER_MS = 3_600_000;
const MOST_ROUTINES = 50;
const MOST_USD = 20;
/** Too many chats are working. It is tried again until it is too late. */
const FULL = 429;

const WhenShape = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('once'), at: z.number().int().positive().max(8.64e15) }),
  z.strictObject({ type: z.literal('days'), days: z.array(z.number().int().min(0).max(6)).min(1).max(7), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
  z.strictObject({ type: z.literal('hours'), every: z.number().int().min(1).max(24 * 7) }),
]);
const Work = z.strictObject({
  folderId: z.string().regex(/^[0-9a-f]{12}$/), isTrusted: z.boolean(), agent: z.string().regex(/^\w[\w:.[\]-]{0,119}$/).nullable(), model: z.string().regex(/^\w[\w:.[\]-]{0,119}$/).nullable(),
  mode: z.enum(['look', 'ask', 'edit']), stopAtUsd: z.number().positive().max(MOST_USD),
  team: z.array(z.string().regex(/^\w[\w:.[\]-]{0,119}$/)).max(MOST_MEMBERS).optional(),
}).refine((w) => !w.team || (w.agent === null && w.mode !== 'look')); // who may only look cannot hand out work
const draft = { title: z.string().trim().min(1).max(LONGEST_TITLE), text: z.string().trim().max(MAX_MESSAGE), when: WhenShape, projectId: z.string().min(1).max(200).nullable(), work: Work.nullable() };
export const Draft = z.strictObject(draft).refine((d) => d.work === null || (d.projectId !== null && d.text !== ''));
const Saved = z.strictObject({
  ...draft, id: z.uuid(), isOn: z.boolean(), nextAt: z.number().nullable(),
  last: z.strictObject({ at: z.number(), how: z.enum(['started', 'missed', 'failed']), chatId: z.string().nullable(), note: z.string() }).nullable(), ringing: z.number().nullable(),
});
const Book = z.strictObject({ schemaVersion: z.literal(1), routines: z.array(Saved) });

export const DOINGS = ['run', 'pause', 'resume', 'remove', 'done', 'later'] as const;
export type Doing = (typeof DOINGS)[number];

interface Parts { chats: Pick<ChatDesk, 'begin' | 'folder' | 'isBusy'>; /** The spaces there are now, or none before the setup is done. */ spaces: () => readonly string[]; folder?: string; now?: () => number; /** False while another copy of the app looks after the routines. */ isTheOne?: () => boolean }

export class RoutineDesk {
  readonly #chats: Parts['chats'];
  readonly #spaces: Parts['spaces'];
  readonly #now: () => number;
  readonly #isTheOne: () => boolean;
  readonly #book: SpaceFile<z.infer<typeof Book>>;
  #timer: NodeJS.Timeout | null = null;
  #isLooking = false;
  /** Being started this moment, before there is a chat to look at. */
  readonly #starting = new Set<string>();

  constructor({ chats, spaces, folder, now = Date.now, isTheOne = () => true }: Parts) {
    this.#chats = chats;
    this.#spaces = spaces;
    this.#now = now;
    this.#isTheOne = isTheOne;
    this.#book = new SpaceFile('routines', Book, { schemaVersion: 1, routines: [] }, folder);
  }

  open(): void { this.#timer ??= setInterval(() => void this.look(), LOOK_MS).unref(); void this.look(); }
  close(): void { if (this.#timer) clearInterval(this.#timer); this.#timer = null; }

  #check(space: string): void { if (!this.#spaces().includes(space)) throw new ChatTrouble(404, 'No such space.'); }
  #all(space: string): readonly Routine[] { return this.#book.read(space).routines; }
  #write(space: string, routines: readonly Routine[]): void { this.#book.write(space, { schemaVersion: 1, routines: [...routines] }); }
  /** Reads again first, because a chat may have taken a while to start. One that was removed meanwhile stays removed. */
  #change(space: string, id: string, part: Partial<Routine>): void { this.#write(space, this.#all(space).map((r) => (r.id === id ? { ...r, ...part } : r))); }

  list(space: string): Routine[] {
    this.#check(space);
    return this.#all(space).toSorted((a, b) => (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity) || a.title.localeCompare(b.title));
  }

  async save(space: string, id: string | null, wanted: RoutineDraft): Promise<Routine> {
    this.#check(space);
    // Also makes sure that the project belongs to this space.
    if (wanted.work && wanted.projectId) await this.#chats.folder(space, wanted.projectId, wanted.work.folderId);
    const all = this.#all(space);
    const before = id === null ? null : all.find((r) => r.id === id);
    if (before === undefined) throw new ChatTrouble(404, 'This routine is not here any more.');
    if (!before && all.length >= MOST_ROUTINES) throw new ChatTrouble(400, `There are ${MOST_ROUTINES} routines already. Remove one first.`);
    const nextAt = nextTime(wanted.when, this.#now());
    if (nextAt === null) throw new ChatTrouble(400, 'That time has already passed. Choose a later one.');
    const routine: Routine = { ...wanted, id: before?.id ?? randomUUID(), isOn: true, nextAt, last: before?.last ?? null, ringing: before?.ringing ?? null };
    this.#write(space, before ? all.map((r) => (r === before ? routine : r)) : [...all, routine]);
    return routine;
  }

  async act(space: string, id: string, doing: Doing): Promise<void> {
    this.#check(space);
    const routine = this.#all(space).find((r) => r.id === id);
    if (!routine) throw new ChatTrouble(404, 'This routine is not here any more.');
    if (doing === 'remove') return this.#write(space, this.#all(space).filter((r) => r.id !== id));
    if (doing === 'pause') return this.#change(space, id, { isOn: false, nextAt: null });
    if (doing === 'done') return this.#change(space, id, { ringing: null });
    if (doing === 'later') return this.#change(space, id, { ringing: null, isOn: true, nextAt: Math.min(this.#now() + LATER_MS, routine.nextAt ?? Infinity) });
    if (doing === 'resume') {
      const nextAt = nextTime(routine.when, this.#now());
      if (nextAt === null) throw new ChatTrouble(400, 'That time has already passed. Choose a later one.');
      return this.#change(space, id, { isOn: true, nextAt });
    }
    if (!routine.work) return this.#change(space, id, { ringing: this.#now() });
    const chatId = await this.#begin(space, routine);
    this.#change(this.#whereIs(id, space), id, { last: { at: this.#now(), how: 'started', chatId, note: '' } });
  }

  /** A routine goes along with its project, so it never works for one space from the page of another. */
  follow(moves: readonly Move[]): void {
    for (const { from, to } of moves) {
      const all = this.#all(from.space);
      const going = all.filter((r) => r.projectId === from.projectId);
      if (!going.length) continue;
      this.#write(from.space, all.filter((r) => r.projectId !== from.projectId));
      this.#write(to.space, [...this.#all(to.space), ...going.map((r) => ({ ...r, projectId: to.projectId }))]);
    }
  }

  /** Its project may have moved to another space while it was starting. */
  #whereIs(id: string, usual: string): string { return this.#spaces().find((s) => this.#all(s).some((r) => r.id === id)) ?? usual; }

  /** Never beside its own last run. */
  async #begin(space: string, { id, title, text, projectId, work, last }: Routine): Promise<string> {
    if (this.#starting.has(id) || (last?.chatId && this.#chats.isBusy(last.chatId))) throw new ChatTrouble(409, 'The last run is still working.');
    this.#starting.add(id);
    const { team, ...rest } = work!;
    try { return await this.#chats.begin(space, { projectId: projectId!, text, title, isAlone: true, ...rest, ...(team && { team: { members: team, stopAtUsd: rest.stopAtUsd } }) }); } finally { this.#starting.delete(id); }
  }

  /** Nobody paused or changed it while it was starting. */
  #isAsLeft(space: string, id: string, { nextAt, isOn }: Pick<Routine, 'nextAt' | 'isOn'>): boolean { return this.#all(space).some((r) => r.id === id && r.nextAt === nextAt && r.isOn === isOn); }

  /** Looks for what is due. Never two at a time, and never throws: this runs by itself. */
  async look(): Promise<void> {
    if (this.#isLooking) return;
    this.#isLooking = true;
    try {
      if (this.#spaces().length === 0 || !this.#isTheOne()) return;
      for (const space of this.#spaces()) for (const { id } of this.#all(space)) {
        // Read again each time: while another one was starting, this one may have been changed, paused or removed.
        const routine = this.#all(space).find((r) => r.id === id);
        try { if (routine?.isOn && routine.nextAt !== null && routine.nextAt <= this.#now()) await this.#due(space, routine, routine.nextAt); }
        catch (error) { console.error('[routines]', error); }
      }
    } finally { this.#isLooking = false; }
  }

  async #due(space: string, routine: Routine, dueAt: number): Promise<void> {
    const now = this.#now();
    const nextAt = nextTime(routine.when, now);
    const after = { nextAt, isOn: nextAt !== null };
    // Written down before anything starts, so a crash in the middle cannot start the same work again and again.
    if (!routine.work) return this.#change(space, routine.id, { ...after, ringing: dueAt, last: { at: now, how: 'started', chatId: null, note: '' } });
    /** Kept even when this time does not start, so the next one still knows whether the last run is working. */
    const before = routine.last?.chatId ?? null;
    const missed = (note: string): void => this.#change(space, routine.id, { ...after, last: { at: dueAt, how: 'missed', chatId: before, note } });
    if (now - dueAt > TOO_LATE_MS) return missed(routine.last?.note === WAITING ? 'Other chats were working the whole time.' : 'Dev Factory was closed at that time.');
    this.#change(space, routine.id, after);
    try {
      const chatId = await this.#begin(space, routine);
      this.#change(this.#whereIs(routine.id, space), routine.id, { last: { at: now, how: 'started', chatId, note: '' } });
    } catch (error) {
      if (!(error instanceof ChatTrouble)) console.error('[routines]', error);
      if (error instanceof ChatTrouble && error.status === FULL) return this.#isAsLeft(space, routine.id, after) ? this.#change(space, routine.id, { isOn: true, nextAt: dueAt, last: { at: now, how: 'failed', chatId: before, note: WAITING } }) : undefined;
      this.#change(space, routine.id, { last: { at: now, how: 'failed', chatId: before, note: error instanceof ChatTrouble ? error.message : 'It could not start. The details are in the terminal.' } });
    }
  }
}
const WAITING = 'Waiting for a free place. Other chats are working.';
