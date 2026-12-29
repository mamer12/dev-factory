import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { z } from 'zod';
import { undisguised } from '../shared/text.ts';
import type { Paper, PaperKind, PaperView } from '../shared/types.ts';
import { ChatTrouble } from './chats.ts';
import { homeFolder, SpaceFile } from './keep.ts';
import type { Move } from './moves.ts';
import { MAX_TEXT, type OfficeKind, officeText } from './paper-text.ts';

export const MAX_PAPER = 25 * 1024 * 1024;
const MOST_PAPERS = 300;
/** Spaces can come together, and then all their documents have to fit in one file. */
const MOST_KEPT = 5000;
const MOST_SHOWN = 300_000;
const LONGEST_NAME = 160;

const Kept = z.strictObject({
  id: z.uuid(), projectId: z.string().min(1).max(200), name: z.string().min(1).max(LONGEST_NAME), kind: z.enum(['pdf', 'picture', 'text', 'docx', 'xlsx', 'pptx']),
  /** The name it has on disk. Never the name it came with. */ file: z.string().regex(/^paper\.[a-z0-9]{1,5}$/), bytes: z.number(), at: z.number(),
});
const Book = z.strictObject({ schemaVersion: z.literal(1), papers: z.array(Kept).max(MOST_KEPT) });
type Kept = z.infer<typeof Kept>;

const starts = (bytes: Buffer, ...codes: number[]): boolean => codes.every((c, i) => bytes[i] === c);
const PICTURES: readonly { type: string; end: string; is: (b: Buffer) => boolean }[] = [
  { type: 'image/png', end: 'png', is: (b) => starts(b, 0x89, 0x50, 0x4e, 0x47) },
  { type: 'image/jpeg', end: 'jpg', is: (b) => starts(b, 0xff, 0xd8, 0xff) },
  { type: 'image/gif', end: 'gif', is: (b) => starts(b, 0x47, 0x49, 0x46, 0x38) },
  { type: 'image/webp', end: 'webp', is: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
];
const OFFICE = new Set(['docx', 'xlsx', 'pptx']);

/** What a file really is, by looking inside. Its name only tells the three office kinds apart. */
function kindOf(name: string, bytes: Buffer): { kind: PaperKind; file: string; text: string | null } {
  if (bytes.length === 0) throw new ChatTrouble(400, 'This file is empty.');
  if (bytes.toString('latin1', 0, 1024).includes('%PDF-')) return { kind: 'pdf', file: 'paper.pdf', text: null };
  const picture = PICTURES.find((p) => p.is(bytes));
  if (picture) return { kind: 'picture', file: `paper.${picture.end}`, text: null };
  const end = extname(name).slice(1).toLowerCase();
  if (starts(bytes, 0x50, 0x4b)) {
    if (!OFFICE.has(end)) throw new ChatTrouble(400, 'This is a packed file. Unpack it first, then add what is inside.');
    try { return { kind: end as OfficeKind, file: `paper.${end}`, text: officeText(end as OfficeKind, bytes) }; } catch (error) {
      console.error('[papers]', error);
      throw new ChatTrouble(400, 'This file could not be read. It may be damaged or far too big.');
    }
  }
  if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) throw new ChatTrouble(400, 'This is an old or locked office file. Save it as docx, xlsx or pptx without a password, then add it again.');
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error('not text');
    return { kind: 'text', file: 'paper.txt', text: null };
  } catch { throw new ChatTrouble(400, 'This kind of file cannot be read here. PDF, Word, Excel, PowerPoint, pictures and text work.'); }
}

/** Documents you picked yourself. Dev Factory keeps its own copy, and nobody reads it before you hand it to a chat. */
export class PaperDesk {
  readonly #book: SpaceFile<z.infer<typeof Book>>;
  readonly #folder: string;
  readonly #hasProject: (space: string, projectId: string) => Promise<boolean>;

  constructor(hasProject: (space: string, projectId: string) => Promise<boolean>, folder = homeFolder()) {
    this.#hasProject = hasProject;
    this.#folder = join(folder, 'papers');
    this.#book = new SpaceFile('papers', Book, { schemaVersion: 1, papers: [] }, folder);
  }

  #folderOf(id: string): string { return join(this.#folder, id); }
  #all(space: string): readonly Kept[] { return this.#book.read(space).papers; }
  #find(space: string, id: string): Kept {
    const found = this.#all(space).find((p) => p.id === id);
    if (!found) throw new ChatTrouble(404, 'This document is not here any more.');
    return found;
  }

  async list(space: string, projectId: string): Promise<Paper[]> {
    if (!await this.#hasProject(space, projectId)) throw new ChatTrouble(404, 'No such project here.');
    return this.#all(space).filter((p) => p.projectId === projectId).map(({ file: _, ...paper }) => paper).toSorted((a, b) => b.at - a.at);
  }

  async add(space: string, projectId: string, rawName: string, bytes: Buffer): Promise<Paper> {
    if (!await this.#hasProject(space, projectId)) throw new ChatTrouble(404, 'No such project here.');
    if (this.#all(space).length >= MOST_PAPERS) throw new ChatTrouble(409, `There is room for ${MOST_PAPERS} documents. Take one away first.`);
    const name = undisguised(rawName).replace(/[\s\uFFFD]+/g, ' ').trim().slice(-LONGEST_NAME) || 'Document';
    const { kind, file, text } = kindOf(name, bytes);
    const kept: Kept = { id: randomUUID(), projectId, name, kind, file, bytes: bytes.length, at: Date.now() };
    const folder = this.#folderOf(kept.id);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    try {
      writeFileSync(join(folder, file), bytes, { mode: 0o400 });
      if (text !== null) writeFileSync(join(folder, 'words.md'), text, { mode: 0o400 });
      chmodSync(folder, 0o500); // a chat that may edit files must not be able to change what you gave it
      this.#book.write(space, { schemaVersion: 1, papers: [...this.#all(space), kept] });
    } catch (error) { this.#erase(kept.id); throw error; }
    const { file: _, ...paper } = kept;
    return paper;
  }

  async see(space: string, id: string): Promise<PaperView> {
    const { file, ...paper } = this.#find(space, id);
    if (paper.kind === 'pdf' || paper.kind === 'picture') return { paper, text: null, isCut: false };
    const text = undisguised(await readFile(join(this.#folderOf(id), paper.kind === 'text' ? file : 'words.md'), 'utf8').then((t) => t.slice(0, MAX_TEXT)));
    return { paper, text: text.slice(0, MOST_SHOWN), isCut: text.length > MOST_SHOWN };
  }

  /** The file itself, only for what a browser can show without running anything in it. */
  async file(space: string, id: string): Promise<{ type: string; bytes: Buffer }> {
    const { kind, file } = this.#find(space, id);
    const type = kind === 'pdf' ? 'application/pdf' : PICTURES.find((p) => file.endsWith(`.${p.end}`))?.type;
    if (!type) throw new ChatTrouble(404, 'There is nothing to show here.');
    return { type, bytes: await readFile(join(this.#folderOf(id), file)) };
  }

  /** Takes away the copy that is kept here. The file you picked stays where it was. */
  remove(space: string, id: string): void {
    this.#find(space, id);
    this.#book.write(space, { schemaVersion: 1, papers: this.#all(space).filter((p) => p.id !== id) });
    this.#erase(id);
  }

  #erase(id: string): void {
    const folder = this.#folderOf(id);
    try { chmodSync(folder, 0o700); } catch { return; } // it is gone already
    rmSync(folder, { recursive: true, force: true });
  }

  /** Documents go along when you move their project to another space. */
  follow(moves: readonly Move[]): void {
    const spaces = [...new Set(moves.map((m) => m.from.space))];
    const going = spaces.flatMap((space) => this.#all(space).flatMap((paper) => { const to = moves.find((m) => m.from.space === space && m.from.projectId === paper.projectId)?.to; return to ? [{ paper, to }] : []; }));
    const gone = new Set(going.map((g) => g.paper.id));
    for (const space of new Set([...spaces, ...going.map((g) => g.to.space)])) {
      const arriving = going.filter((g) => g.to.space === space).map(({ paper, to }) => ({ ...paper, projectId: to.projectId }));
      const staying = this.#all(space).filter((p) => !gone.has(p.id));
      this.#book.write(space, { schemaVersion: 1, papers: [...staying, ...arriving] });
    }
  }

  /** Where a chat of this project finds the documents it was handed. */
  hand(space: string, projectId: string, ids: readonly string[]): { name: string; folder: string; path: string }[] {
    return ids.map((id) => {
      const { projectId: owner, name, kind, file } = this.#find(space, id);
      if (owner !== projectId) throw new ChatTrouble(404, 'That document belongs to another project.');
      const folder = this.#folderOf(id);
      return { name, folder, path: join(folder, OFFICE.has(kind) ? 'words.md' : file) };
    });
  }
}
