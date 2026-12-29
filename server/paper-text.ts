import { strFromU8, unzipSync } from 'fflate';

/** Word, Excel and PowerPoint files are zip folders full of XML. This takes the words out, and nothing in them is ever run. */
export type OfficeKind = 'docx' | 'xlsx' | 'pptx';

export const MAX_TEXT = 2_000_000;
/** All parts that are read, unpacked. A small file can claim to hold far more than it looks. */
const MAX_UNPACKED = 40 * 1024 * 1024;
const MOST_PARTS = 500;
const MOST_COLUMNS = 60;
const MOST_ROWS = 5000;
const DAY = 86_400_000;
/** Excel counts days from here. */
const EXCEL_START = Date.UTC(1899, 11, 30);

const NAMED: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (xml: string): string => xml.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
  if (name) return NAMED[name.toLowerCase()] ?? all;
  const code = hex ? parseInt(hex, 16) : Number(dec);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});

interface Tag { name: string; raw: string; /** The words right after it, up to the next one. */ after: string; isEnd: boolean; isWhole: boolean }
/** Walks through the tags once, from start to end, so a strange file cannot make it slow. */
function* tags(xml: string): Generator<Tag> {
  let at = xml.indexOf('<');
  while (at !== -1) {
    const end = xml.indexOf('>', at);
    if (end === -1) return;
    const next = xml.indexOf('<', end);
    const raw = xml.slice(at + 1, end);
    const isEnd = raw.startsWith('/');
    yield { name: /^\/?(?:[\w.-]+:)?([\w.-]+)/.exec(raw.slice(0, 80))?.[1] ?? '', raw, after: next === -1 ? '' : xml.slice(end + 1, next), isEnd, isWhole: raw.endsWith('/') };
    at = next;
  }
}
const attribute = (raw: string, name: string): string => {
  const from = raw.indexOf(` ${name}="`);
  if (from === -1) return '';
  const start = from + name.length + 3;
  return plain(raw.slice(start, raw.indexOf('"', start)));
};

type Parts = Readonly<Record<string, string>>;
function open(bytes: Uint8Array, wanted: RegExp): Parts {
  let [size, count] = [0, 0];
  const found = unzipSync(bytes, {
    filter: ({ name, size: packed, originalSize }) => {
      if (!wanted.test(name)) return false;
      // A file can lie about one of the two, and can list the same piece many times.
      size += Math.max(packed, originalSize);
      if (size > MAX_UNPACKED || ++count > MOST_PARTS) throw new Error('This file is too big to read.');
      return true;
    },
  });
  return Object.fromEntries(Object.entries(found).map(([name, part]) => [name, strFromU8(part)]));
}

const cell = (text: string): string => text.replace(/\s+/g, ' ').trim().replaceAll('|', '\\|');
function table(rows: readonly (readonly string[])[]): string {
  const wide = Math.max(0, ...rows.map((r) => r.length));
  if (!wide) return '';
  const line = (r: readonly string[]): string => `| ${Array.from({ length: wide }, (_, i) => cell(r[i] ?? '')).join(' | ')} |`;
  return [line(rows[0]!), `|${' --- |'.repeat(wide)}`, ...rows.slice(1).map(line)].join('\n');
}

/** Puts pieces together until there is enough to read. A tiny file can ask for the same thing a million times. */
function pile(): { add: (piece: string) => void; isFull: () => boolean; text: () => string } {
  const pieces: string[] = [];
  let size = 0;
  return { add: (piece) => { pieces.push(piece); size += piece.length; }, isFull: () => size >= MAX_TEXT, text: () => pieces.join('\n\n') };
}

function word(parts: Parts): string {
  const out = pile();
  const rows: string[][] = [];
  let [text, prefix, depth, inCell] = ['', '', 0, ''];
  for (const { name, raw, after, isEnd, isWhole } of tags(parts['word/document.xml'] ?? '')) {
    if (out.isFull()) break;
    if (name === 't' && !isEnd && !isWhole) text += plain(after);
    else if (name === 'tab' && !isEnd && !raw.includes('w:val')) text += '\t';
    else if (name === 'br' && !isEnd) text += '\n';
    else if (name === 'pStyle') prefix = /^(?:Title|Heading([1-6]))$/i.test(attribute(raw, 'w:val')) ? `${'#'.repeat(Number(/\d/.exec(attribute(raw, 'w:val'))?.[0] ?? 1))} ` : prefix;
    else if (name === 'numPr' && !isEnd) prefix ||= '- ';
    else if (name === 'p' && (isEnd || isWhole)) {
      if (depth) inCell += `${text} `; else if (text.trim()) out.add(prefix + text.trim());
      [text, prefix] = ['', ''];
    } else if (name === 'tbl') {
      depth += isEnd ? -1 : 1;
      if (isEnd && depth === 0) { out.add(table(rows)); rows.length = 0; }
    } else if (name === 'tr' && !isEnd && depth === 1) { if (rows.length < MOST_ROWS) rows.push([]); }
    else if (name === 'tc' && depth === 1) { if (isEnd && (rows.at(-1)?.length ?? MOST_COLUMNS) < MOST_COLUMNS) rows.at(-1)!.push(inCell); inCell = ''; }
  }
  return out.text();
}

function slides(parts: Parts): string {
  const number = (name: string): number => Number(/(\d+)\.xml$/.exec(name)?.[1] ?? 0);
  const out = pile();
  const names = Object.keys(parts).toSorted((a, b) => number(a) - number(b));
  for (const [i, file] of names.entries()) {
    if (out.isFull()) break;
    out.add(`## Slide ${i + 1}`);
    let text = '';
    for (const { name, after, isEnd, isWhole } of tags(parts[file]!)) {
      if (name === 't' && !isEnd && !isWhole) text += plain(after);
      else if (name === 'p' && isEnd) { if (text.trim()) out.add(text.trim()); text = ''; }
    }
  }
  return out.text();
}

/** Which looks of a cell mean a date. Excel itself only stores a number. */
function dateLooks(xml: string): Set<number> {
  const own = new Set<number>();
  const dates = new Set<number>();
  let [isIn, i] = [false, 0];
  for (const { name, raw, isEnd } of tags(xml)) {
    if (name === 'numFmt' && !isEnd && /[ymdhs]/i.test(attribute(raw, 'formatCode').slice(0, 200).replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))) own.add(Number(attribute(raw, 'numFmtId')));
    else if (name === 'cellXfs') isIn = !isEnd;
    else if (name === 'xf' && isIn && !isEnd) {
      const id = Number(attribute(raw, 'numFmtId'));
      if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || own.has(id)) dates.add(i);
      i++;
    }
  }
  return dates;
}
function date(days: number): string {
  const at = new Date(EXCEL_START + Math.round(days * DAY / 1000) * 1000);
  if (Number.isNaN(at.getTime())) return String(days);
  const [day, time] = [at.toISOString().slice(0, 10), at.toISOString().slice(11, 16)];
  return days < 1 ? time : time === '00:00' ? day : `${day} ${time}`;
}
const column = (ref: string): number => [...(/^[A-Z]{1,3}/.exec(ref)?.[0] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function sheets(parts: Parts): string {
  const shared: string[] = [];
  let text = '';
  for (const { name, after, isEnd, isWhole } of tags(parts['xl/sharedStrings.xml'] ?? '')) {
    if (name === 't' && !isEnd && !isWhole) text += plain(after);
    else if (name === 'si' && (isEnd || isWhole)) { shared.push(text); text = ''; }
  }
  const dates = dateLooks(parts['xl/styles.xml'] ?? '');
  const files = new Map([...tags(parts['xl/_rels/workbook.xml.rels'] ?? '')].filter((t) => t.name === 'Relationship').map((t) => [attribute(t.raw, 'Id'), attribute(t.raw, 'Target').replace(/^\/?(?:xl\/)?/, 'xl/')]));
  const out = pile();
  for (const { name: tagName, raw, isEnd: isClosing } of tags(parts['xl/workbook.xml'] ?? '')) {
    if (tagName !== 'sheet' || isClosing) continue;
    if (out.isFull()) break;
    const file = files.get(attribute(raw, 'r:id')) ?? '';
    files.delete(attribute(raw, 'r:id')); // every sheet has a file of its own
    const { rows, isCut } = sheet(parts[file] ?? '', shared, dates);
    out.add(`## ${attribute(raw, 'name').slice(0, 200)}`);
    out.add(table(rows) || 'This sheet is empty.');
    if (isCut) out.add('Only the first part of this sheet is shown.');
  }
  return out.text();
}

function sheet(xml: string, shared: readonly string[], dates: ReadonlySet<number>): { rows: string[][]; isCut: boolean } {
  const rows: string[][] = [];
  let [at, kind, style, value, size, isCut] = [0, '', 0, '', 0, false];
  for (const { name, raw, after, isEnd, isWhole } of tags(xml)) {
    if (size > MAX_TEXT) { isCut = true; break; }
    if (name === 'row' && !isEnd) { if (rows.length >= MOST_ROWS) { isCut = true; break; } rows.push([]); at = 0; }
    else if (name === 'c' && !isEnd) {
      const ref = column(attribute(raw, 'r'));
      [at, kind, style, value] = [ref >= 0 ? ref : at, attribute(raw, 't'), Number(attribute(raw, 's')), ''];
      if (isWhole) at++;
    } else if ((name === 'v' || name === 't') && !isEnd && !isWhole) value += plain(after);
    else if (name === 'c' && isEnd) {
      const shown = kind === 's' ? shared[Number(value)] ?? '' : kind === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : (!kind || kind === 'n') && value && dates.has(style) ? date(Number(value)) : value;
      if (at < MOST_COLUMNS && rows.length) { rows.at(-1)![at] = shown; size += shown.length; }
      at++;
    }
  }
  return { rows: rows.map((r) => Array.from(r, (c) => c ?? '')).filter((r) => r.some(Boolean)), isCut };
}

const READ: Readonly<Record<OfficeKind, { wanted: RegExp; say: (parts: Parts) => string }>> = {
  docx: { wanted: /^word\/document\.xml$/, say: word },
  xlsx: { wanted: /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[\w.-]+\.xml)$/, say: sheets },
  pptx: { wanted: /^ppt\/slides\/slide\d+\.xml$/, say: slides },
};

/** The words of an office file, as simple Markdown. */
export function officeText(kind: OfficeKind, bytes: Uint8Array): string {
  const { wanted, say } = READ[kind];
  const parts = open(bytes, wanted);
  if (Object.keys(parts).length === 0) throw new Error('This does not look like a file of that kind.');
  return say(parts).slice(0, MAX_TEXT);
}
