/**
 * Messages and daily reports that Control Center, another app on this computer, has already collected.
 * They are only read, never changed or passed on, and only in a space where someone switched them on.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import type { MailRoom } from '../shared/types.ts';
import { clean, hideSecrets, undisguised } from '../shared/text.ts';
import { canReadRecords, reading } from './adapter/tool-records.ts';
import { SpaceFile } from './keep.ts';

const DAY_MS = 86_400_000;
const DAYS_BACK = 14;
/** Counted apart, so many newsletters cannot push out the one message that needs you. */
const MOST_NEEDED = 200;
const MOST_OTHERS = 100;
const MOST_REPORTS = 14;
const LONGEST_MESSAGE = 4000;
const LONGEST_REPORT = 20_000;
/** Times before this are seconds, not milliseconds. */
const SECONDS_BELOW = 1e11;

const Choice = z.strictObject({ schemaVersion: z.literal(1), isOn: z.boolean() });
type Choice = z.infer<typeof Choice>;
const OFF: Choice = { schemaVersion: 1, isOn: false };

const MESSAGES = `select id, source, who, chat, substr(text, 1, ${LONGEST_MESSAGE}) as text, substr(summary, 1, 600) as summary, needs_action, substr(suggested_task, 1, 300) as task,
  coalesce(sent_at, created_at) as at, created_at from inbox where status = 'new' and coalesce(needs_action = 1, 0) = ? and created_at > ? order by created_at desc limit ?`;
const REPORTS = `select id, day, kind, substr(markdown, 1, ${LONGEST_REPORT}) as text from briefs order by created_at desc limit ${MOST_REPORTS}`;

export const mailPath = (env: NodeJS.ProcessEnv = process.env): string => env.DEV_FACTORY_MAIL ?? join(env.XDG_STATE_HOME ?? join(homedir(), '.local/state'), 'control-center/control-center.db');

const number = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const inMs = (v: unknown): number => (number(v) < SECONDS_BELOW ? number(v) * 1000 : number(v));
/** Written by other people: secrets are hidden and invisible characters are taken out, so nothing can be disguised with them. */
const readable = (v: unknown): string => (typeof v === 'string' ? undisguised(hideSecrets(v.replace(/\r\n?|[\u2028\u2029]/g, '\n'))).trim() : '');

export class MailDesk {
  readonly #path: string;
  readonly #choices: SpaceFile<Choice>;

  readonly #canRead: () => boolean;

  constructor({ path = mailPath(), folder, canRead = canReadRecords }: { path?: string; folder?: string; canRead?: () => boolean } = {}) {
    this.#canRead = canRead;
    this.#path = path;
    this.#choices = new SpaceFile('mail', Choice, OFF, folder);
  }

  /** Without a yes for this space, nothing of the messages is opened, not even how many there are. */
  look(space: string, now = Date.now()): MailRoom {
    const isFound = existsSync(this.#path);
    const { isOn } = this.#choices.read(space);
    const nothing: MailRoom = { isFound, isOn, trouble: '', messages: [], reports: [] };
    if (!isFound || !isOn) return nothing;
    if (!this.#canRead()) return { ...nothing, trouble: 'Your messages cannot be read with this version of Node. Install Node 22.13 or newer and start Dev Factory again.' };
    const since = now - DAYS_BACK * DAY_MS;
    try {
      return reading(this.#path, nothing, (ask) => ({
        ...nothing,
        messages: [...ask(MESSAGES, 1, since, MOST_NEEDED), ...ask(MESSAGES, 0, since, MOST_OTHERS)].map((r) => ({
          id: String(r.id), source: clean(r.source, 20), who: clean(r.who, 60) || 'Someone', chat: clean(r.chat, 90), text: readable(r.text), summary: clean(r.summary, 220),
          needsYou: number(r.needs_action) === 1, task: clean(r.task, 120), at: inMs(r.at), arrivedAt: inMs(r.created_at),
        })).toSorted((a, b) => b.arrivedAt - a.arrivedAt),
        reports: ask(REPORTS).map((r) => ({ id: String(r.id), day: clean(r.day, 10), kind: clean(r.kind, 20), text: readable(r.text) })),
      }));
    } catch (error) {
      console.error('[mail]', error);
      return { ...nothing, trouble: 'The messages could not be read. Control Center may have changed how it stores them.' };
    }
  }

  /** A space that is made later can get the name of one that was taken away. It has to be asked again. */
  forget(spaces: readonly string[]): void { for (const space of spaces) if (this.#choices.read(space).isOn) this.choose(space, false); }

  choose(space: string, isOn: boolean): void { this.#choices.write(space, { schemaVersion: 1, isOn }); }
}
