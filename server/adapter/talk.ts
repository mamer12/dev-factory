import { open } from 'node:fs/promises';
import type { ChatLine } from '../../shared/types.ts';
import { activityName, hideSecrets } from '../../shared/text.ts';
import { parseLine } from './transcript.ts';

/** Enough for a long evening of talking. Older lines stay in Claude Code. */
const MOST_READ = 6 * 1024 * 1024;
const MOST_LINES = 400;
const LONGEST = 24_000;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const short = (text: string): string => (text.length > LONGEST ? `${text.slice(0, LONGEST)}\n…` : text);
/** Cut before the patterns run, so a hostile, huge text cannot make them slow. */
export const said = (text: string): string => hideSecrets(short(text)).trim();

/** Programs put notes around what a person types. They are searched for only once each, so odd text cannot make this slow. */
function withoutNotes(raw: string): string {
  let out = '';
  let at = 0;
  for (const open of raw.matchAll(/<(system-reminder|ide_\w{1,40})>/g)) {
    if (open.index < at) continue;
    const close = `</${open[1]}>`;
    const end = raw.indexOf(close, open.index);
    if (end < 0) break;
    out += raw.slice(at, open.index);
    at = end + close.length;
  }
  return out + raw.slice(at);
}

/** The text between two marks, or nothing. */
function between(raw: string, from: string, to: string): string {
  const start = raw.indexOf(from);
  const end = start < 0 ? -1 : raw.indexOf(to, start);
  return end < 0 ? '' : raw.slice(start + from.length, end);
}

/** What a person typed, without the notes that programs put around it. */
export function typed(all: string): string {
  const raw = all.slice(0, LONGEST * 4);
  const command = /^\s*\/?([^<\s]{1,200})\s*$/.exec(between(raw, '<command-name>', '</command-name>'))?.[1];
  if (command) return said(`/${command} ${between(raw, '<command-args>', '</command-args>')}`);
  if (/^\s*<(?:local-command-|task-notification|bash-std)/.test(raw)) return '';
  return said(withoutNotes(raw));
}

/** Several things done in a row become one quiet line. */
export function addDid(lines: readonly ChatLine[], did: string, id: string, at: number): ChatLine[] {
  const last = lines.at(-1);
  if (last?.who !== 'did') return [...lines, { id, who: 'did', text: did, at }];
  return last.text.split(', ').includes(did) ? [...lines] : [...lines.slice(0, -1), { ...last, text: `${last.text}, ${did[0]!.toLowerCase()}${did.slice(1)}` }];
}

export function linesFrom(rows: readonly string[]): ChatLine[] {
  let lines: ChatLine[] = [];
  for (const raw of rows) {
    if (!raw.includes('"user"') && !raw.includes('"assistant"')) continue;
    const row = parseLine(raw);
    if (!row || row.isSidechain === true || row.isMeta === true || !isObject(row.message)) continue;
    const at = Date.parse(str(row.timestamp)) || 0;
    const id = str(row.uuid) || `${lines.length}`;
    const { content } = row.message;
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content.filter(isObject) : [];
    if (row.isCompactSummary === true) { lines = addDid(lines, 'Summed up the talk so far', id, at); continue; }
    blocks.forEach((block, i) => {
      if (block.type === 'tool_use' && row.type === 'assistant') { lines = addDid(lines, activityName(str(block.name)), `${id}.${i}`, at); return; }
      if (block.type !== 'text' || (row.type !== 'user' && row.type !== 'assistant')) return;
      const isYou = row.type === 'user';
      const text = isYou ? typed(str(block.text)) : said(str(block.text));
      if (!text) return;
      if (isYou && text.startsWith('[Request interrupted')) lines = addDid(lines, 'Stopped by you', `${id}.${i}`, at);
      else lines = [...lines, { id: `${id}.${i}`, who: isYou ? 'you' : 'them', text, at }];
    });
  }
  return lines;
}

export interface Talk { lines: ChatLine[]; isCut: boolean }

/** The last part of a conversation. The only place where message text is read, and only for a chat someone opened. */
export async function readTalk(path: string): Promise<Talk> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const start = Math.max(0, size - MOST_READ);
    const buffer = Buffer.alloc(size - start);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
    const rows = buffer.toString('utf8', 0, bytesRead).split('\n');
    const lines = linesFrom(start > 0 ? rows.slice(1) : rows);
    return { lines: lines.slice(-MOST_LINES), isCut: start > 0 || lines.length > MOST_LINES };
  } finally { await file.close(); }
}
