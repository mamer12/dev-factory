/** Reads the simple formatting agents write. The result is plain data, so nothing in it can ever become a tag. */
export type Inline = { kind: 'text' | 'code'; text: string } | { kind: 'strong' | 'em'; inner: Inline[] } | { kind: 'link'; url: string; text: string };
export type Block =
  | { kind: 'paragraph' | 'quote'; inner: Inline[] }
  | { kind: 'heading'; level: number; inner: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'list'; items: { depth: number; /** "1." for numbered ones. */ number: string; inner: Inline[] }[] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'line' };

/** Every part has a longest length, so odd text cannot make this slow. */
const TOKEN = /`([^`\n]{1,2000})`|\*\*([^\n]{1,600}?)\*\*|(?<![\w*])\*([^*\s][^*\n]{0,300})\*(?![\w*])|\[([^\]\n]{1,300})\]\(([^)\s]{1,2000})\)|(https?:\/\/[^\s<>()`"'*]{1,2000})/g;
const WEB = /^https?:\/\//i;
const DEEPEST = 4;

export function inline(text: string, depth = 0): Inline[] {
  if (depth > DEEPEST) return [{ kind: 'text', text }];
  const out: Inline[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) });
    at = m.index + m[0].length;
    const [, code, strong, em, label, target, bare] = m;
    if (code !== undefined) out.push({ kind: 'code', text: code });
    else if (strong !== undefined) out.push({ kind: 'strong', inner: inline(strong, depth + 1) });
    else if (em !== undefined) out.push({ kind: 'em', inner: inline(em, depth + 1) });
    // A link to a file on this computer would lead nowhere from a page, so only its name is shown.
    else if (label !== undefined) out.push(WEB.test(target!) ? { kind: 'link', url: target!, text: label } : { kind: 'code', text: label });
    else {
      const url = bare!.replace(/[.,;:!?]+$/, '');
      out.push({ kind: 'link', url, text: url });
      at -= bare!.length - url.length;
    }
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}

const ITEM = /^(\s*)(?:[-*+]|(\d{1,4})[.)])\s+(.*)$/;
/** Longer lines are not rulers, and checking them could take very long. */
const LONGEST_RULER = 1000;
const RULER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const cells = (row: string): Inline[][] => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));

export function markdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  const take = (is: (line: string) => boolean): string[] => { const from = i; while (i < lines.length && is(lines[i]!)) i++; return lines.slice(from, i); };
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) { i++; continue; }
    const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      i++;
      const text = take((l) => !l.trim().startsWith(fence)).join('\n');
      i++;
      out.push({ kind: 'code', text });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { i++; out.push({ kind: 'heading', level: heading[1]!.length, inner: inline(heading[2]!) }); continue; }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { i++; out.push({ kind: 'line' }); continue; }
    if (/^\s*>/.test(line)) { out.push({ kind: 'quote', inner: inline(take((l) => /^\s*>/.test(l)).map((l) => l.replace(/^\s*>\s?/, '')).join('\n')) }); continue; }
    if (line.includes('|') && (lines[i + 1]?.length ?? 0) < LONGEST_RULER && RULER.test(lines[i + 1] ?? '') && lines[i + 1]!.includes('-')) {
      i += 2;
      out.push({ kind: 'table', head: cells(line), rows: take((l) => l.includes('|') && l.trim() !== '').map(cells) });
      continue;
    }
    if (ITEM.test(line)) {
      const items: { depth: number; number: string; text: string }[] = [];
      for (const row of take((l) => ITEM.test(l) || /^\s{2,}\S/.test(l))) {
        const m = ITEM.exec(row);
        if (m) items.push({ depth: Math.min(DEEPEST, Math.floor(m[1]!.replace(/\t/g, '  ').length / 2)), number: m[2] ? `${m[2]}.` : '', text: m[3]! });
        else { const last = items.pop()!; items.push({ ...last, text: `${last.text}\n${row.trim()}` }); }
      }
      out.push({ kind: 'list', items: items.map(({ text, ...item }) => ({ ...item, inner: inline(text) })) });
      continue;
    }
    const from = i;
    i++;
    take((l) => l.trim() !== '' && !/^\s*(?:`{3,}|~{3,}|#{1,6}\s|>)/.test(l) && !ITEM.test(l));
    out.push({ kind: 'paragraph', inner: inline(lines.slice(from, i).join('\n')) });
  }
  return out;
}
