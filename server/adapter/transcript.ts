import { open, type FileHandle } from 'node:fs/promises';

/** Facts read from the end of a transcript. No message text is ever returned. */
export interface TailFacts {
  model: string;
  lastTool: string | null;
  memoryTokens: number | null;
  title: string;
}

const EMPTY: TailFacts = { model: '', lastTool: null, memoryTokens: null, title: '' };
const FIRST_READ = 256 * 1024;
const LAST_READ = 4 * 1024 * 1024;
const HEAD_READ = 128 * 1024;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function parseLine(line: string): Json | null {
  try {
    const value: unknown = JSON.parse(line);
    return isObject(value) ? value : null;
  } catch {
    return null; // half-written last line, or a line cut by the read window
  }
}

function contextSize(usage: unknown): number | null {
  if (!isObject(usage)) return null;
  const total = num(usage.input_tokens) + num(usage.cache_read_input_tokens) + num(usage.cache_creation_input_tokens);
  return total > 0 ? total : null;
}

export function factsFrom(lines: readonly string[]): TailFacts {
  let { model, lastTool, memoryTokens, title } = EMPTY;
  let settled = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    const wantsTitle = !title && (line.includes('"custom-title"') || line.includes('"ai-title"'));
    if (!wantsTitle && (settled || !line.includes('"assistant"'))) continue;
    const row = parseLine(line);
    if (!row) continue;
    if (row.type === 'custom-title' || row.type === 'ai-title') {
      title ||= str(row.customTitle) || str(row.aiTitle);
      continue;
    }
    if (settled || row.type !== 'assistant' || !isObject(row.message)) continue;
    const { message } = row;
    const name = str(message.model);
    if (!name || name.startsWith('<')) continue;
    model = name;
    memoryTokens = contextSize(message.usage);
    const blocks = Array.isArray(message.content) ? message.content.filter(isObject) : [];
    lastTool = str(blocks.findLast((b) => b.type === 'tool_use')?.name) || null;
    settled = true;
  }
  return { model, lastTool, memoryTokens, title };
}

async function readRange(file: FileHandle, start: number, length: number): Promise<string> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, start);
  return buffer.toString('utf8', 0, bytesRead);
}

export async function readTail(path: string): Promise<TailFacts> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    let facts = EMPTY;
    for (let want = FIRST_READ; ; want *= 4) {
      const start = Math.max(0, size - want);
      const lines = (await readRange(file, start, size - start)).split('\n');
      facts = factsFrom(start > 0 ? lines.slice(1) : lines);
      if (facts.model || start === 0 || want >= LAST_READ) return facts;
    }
  } finally {
    await file.close();
  }
}

const slugOf = (folder: string): string => folder.replace(/[^A-Za-z0-9]/g, '-');

/** Every folder the start and end of a transcript mention. A session can move, so there may be several. */
function foldersIn(chunk: string): string[] {
  return [...chunk.matchAll(/"(?:cwd|relocatedCwd)":("(?:[^"\\]|\\.)*")/g)].map((m) => str(parseString(m[1]!)));
}

function parseString(json: string): unknown {
  try { return JSON.parse(json); } catch { return ''; }
}

/** The folder this session belongs to now: the one its project slug was made from. */
export async function readCwd(path: string, slug: string, hints: readonly string[] = []): Promise<string> {
  const known = hints.find((h) => slugOf(h) === slug);
  if (known) return known;
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    const head = foldersIn(await readRange(file, 0, Math.min(size, HEAD_READ)));
    const match = head.find((f) => slugOf(f) === slug);
    if (match) return match;
    const start = Math.max(0, size - FIRST_READ);
    const tail = foldersIn(await readRange(file, start, size - start));
    return tail.findLast((f) => slugOf(f) === slug) ?? hints.find(Boolean) ?? head[0] ?? '';
  } finally {
    await file.close();
  }
}
