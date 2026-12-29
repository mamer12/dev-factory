import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { officeText } from '../server/paper-text.ts';
import { PaperDesk } from '../server/papers.ts';
import { movesBetween } from '../server/moves.ts';
import { markdown } from '../web/src/markdown.ts';
import { withoutPaths } from '../shared/text.ts';

const zip = (files: Record<string, string>): Buffer => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))));
const word = (body: string): Buffer => zip({ 'word/document.xml': `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>` });
const p = (text: string, style = ''): string => `<w:p>${style && `<w:pPr>${style}</w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

function setUp() {
  const folder = mkdtempSync(join(tmpdir(), 'diwan-home-'));
  return { folder, desk: new PaperDesk(async (space, project) => space !== 'gone' && project !== 'gone', folder) };
}
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

test('reads the words of a Word file: headings, lists, tables and signs', () => {
  const cell = (text: string): string => `<w:tc>${p(text)}</w:tc>`;
  const file = word([
    p('Winter menu', '<w:pStyle w:val="Heading2"/>'), p('Tea &amp; cake &lt;b&gt;', '<w:tabs><w:tab w:val="left"/></w:tabs>'), p('Mint', '<w:numPr><w:ilvl w:val="0"/></w:numPr>'),
    `<w:tbl><w:tr>${cell('Tea')}${cell('Price')}</w:tr><w:tr>${cell('Mint | cold')}${cell('2')}</w:tr></w:tbl>`, '<w:p/>', p('&#8364;3 &#x1F375;'),
  ].join(''));
  expect(officeText('docx', file)).toBe('## Winter menu\n\nTea & cake <b>\n\n- Mint\n\n| Tea | Price |\n| --- | --- |\n| Mint \\| cold | 2 |\n\n€3 🍵');
});

test('reads every sheet of an Excel file, with dates as dates', () => {
  const file = zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Stock" sheetId="1" r:id="rId7"/><sheet name="Empty" sheetId="2" r:id="rId8"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId7" Target="worksheets/sheet9.xml"/><Relationship Id="rId8" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Tea</t></si><si><r><t>Best </t></r><r><t>before</t></r></si></sst>',
    'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[Red]&quot;day&quot;0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet9.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" s="1"><v>4.5</v></c><c r="B2" t="b"><v>1</v></c><c r="C2" s="2" t="n"><v>46022.5</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>',
  });
  expect(officeText('xlsx', file)).toBe('## Stock\n\n| Tea |  | Best before |\n| --- | --- | --- |\n| 4.5 | TRUE | 2025-12-31 12:00 |\n\n## Empty\n\nThis sheet is empty.');
});

test('reads slides in the order they are shown by number', () => {
  const slide = (text: string): string => `<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`;
  expect(officeText('pptx', zip({ 'ppt/slides/slide10.xml': slide('Last'), 'ppt/slides/slide2.xml': slide('First') }))).toBe('## Slide 1\n\nFirst\n\n## Slide 2\n\nLast');
});

test('keeps its own copy, shows it only where it belongs, and takes it away again', async () => {
  const { desk, folder } = setUp();
  const menu = await desk.add('work', 'shop', '../../etc/\u202emenu.docx', word(p('Tea')));
  expect(menu).toMatchObject({ kind: 'docx', name: '../../etc/ menu.docx' });
  expect(readdirSync(join(folder, 'papers', menu.id)).toSorted()).toEqual(['paper.docx', 'words.md']);
  expect(await desk.see('work', menu.id)).toMatchObject({ text: 'Tea', isCut: false });
  expect([(await desk.list('work', 'shop')).length, (await desk.list('work', 'other')).length, (await desk.list('home', 'shop')).length]).toEqual([1, 0, 0]);
  await expect(desk.see('home', menu.id)).rejects.toThrow('not here');
  await expect(desk.file('work', menu.id)).rejects.toThrow('nothing to show');
  expect(() => desk.hand('work', 'other', [menu.id])).toThrow('another project');
  const [handed] = desk.hand('work', 'shop', [menu.id]);
  expect(readFileSync(handed!.path, 'utf8')).toBe('Tea');
  expect(() => desk.remove('home', menu.id)).toThrow('not here');
  desk.remove('work', menu.id);
  expect([existsSync(handed!.folder), await desk.list('work', 'shop')]).toEqual([false, []]);
});

test('goes by what a file is, not by its name', async () => {
  const { desk } = setUp();
  const kind = async (name: string, bytes: Buffer | string): Promise<string> => (await desk.add('work', 'shop', name, Buffer.from(bytes as string))).kind;
  expect(await kind('photo.txt', Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]))).toBe('picture');
  expect(await kind('page.html', '<script>alert(1)</script>')).toBe('text');
  expect(await kind('scan.png', '%PDF-1.7')).toBe('pdf');
  await expect(desk.list('work', 'gone')).rejects.toThrow('No such project');
  await expect(kind('a.docx', '')).rejects.toThrow('empty');
  await expect(kind('a.zip', zip({ a: 'b' }))).rejects.toThrow('packed');
  await expect(kind('a.docx', zip({ a: 'b' }))).rejects.toThrow('could not be read');
  await expect(kind('a.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))).rejects.toThrow('old or locked');
  await expect(kind('a.exe', Buffer.from([0x4d, 0x5a, 0, 0xff]))).rejects.toThrow('cannot be read');
  await expect(kind('big.docx', zip({ 'word/document.xml': ' '.repeat(41 * 1024 * 1024) }))).rejects.toThrow('far too big');
}, 20_000);

test('your message names the documents without the long way to them', () => {
  expect(withoutPaths('Hi: /there\n\nRead these documents first:\n- a: /b.pdf: /home/me/my papers/1/paper.pdf')).toBe('Hi: /there\n\nWith these documents:\n- a: /b.pdf');
  expect(withoutPaths('- see: /tmp')).toBe('- see: /tmp');
});

const quick = (work: () => unknown): void => { const t = performance.now(); try { work(); } catch { /* refusing is fine */ } expect(performance.now() - t).toBeLessThan(5000); };

test('a hostile office file is refused or cut short, and never slow', () => {
  const row = `<row>${'<c><v>123456</v></c>'.repeat(60)}</row>`;
  const listed = (sheets: string, more: Record<string, string>): Buffer => zip({ 'xl/workbook.xml': sheets, 'xl/_rels/workbook.xml.rels': '<Relationship Id="r" Target="worksheets/s.xml"/>', ...more });
  quick(() => officeText('xlsx', listed('<sheet name="a" r:id="r"/>'.repeat(3000), { 'xl/worksheets/s.xml': row.repeat(5000) })));
  quick(() => officeText('xlsx', listed('<a/>', { 'xl/styles.xml': `<numFmt numFmtId="200" formatCode="${'['.repeat(400_000)}"/>` })));
  quick(() => officeText('xlsx', listed('<sheet name="a" r:id="r"/>', { 'xl/sharedStrings.xml': `<si><t>${'x'.repeat(1_000_000)}</t></si>`, 'xl/worksheets/s.xml': `<row>${'<c t="s"><v>0</v></c>'.repeat(60)}</row>`.repeat(5000) })));
  quick(() => officeText('docx', word(`<w:tbl><w:tr>${'<w:tc></w:tc>'.repeat(20_000)}</w:tr>${'<w:tr><w:tc></w:tc></w:tr>'.repeat(20_000)}</w:tbl>`)));
  quick(() => markdown(`a | b\n|${' '.repeat(200_000)}x`));
}, 30_000);

test('a file that lies about its size is refused', () => {
  // One stored piece, listed many times, each time as empty.
  const base = zipSync({ 'xl/worksheets/a0000.xml': [new Uint8Array(3_000_000).fill(97), { level: 0 }] });
  const view = new DataView(base.buffer);
  const [end, from] = [base.length - 22, view.getUint32(base.length - 6, true)];
  const entries = Array.from({ length: 80 }, (_, i) => { const r = base.slice(from, end); new DataView(r.buffer).setUint32(24, 0, true); r.set(strToU8(`xl/worksheets/a${String(i).padStart(4, '0')}.xml`), 46); return r; });
  const tail = base.slice(end);
  const t = new DataView(tail.buffer);
  t.setUint16(8, 80, true); t.setUint16(10, 80, true); t.setUint32(12, 80 * (end - from), true);
  expect(() => officeText('xlsx', Buffer.concat([base.slice(0, from), ...entries, tail]))).toThrow('too big');
});

test('documents move along with their project, and nobody can change the copy', async () => {
  const { desk, folder } = setUp();
  const [menu, other] = [await desk.add('work', 'shop', 'menu.txt', Buffer.from('Tea')), await desk.add('work', 'garden', 'plan.txt', Buffer.from('Roses'))];
  expect([statSync(join(folder, 'papers', menu.id)).mode & 0o777, statSync(join(folder, 'papers', menu.id, 'paper.txt')).mode & 0o777]).toEqual([0o500, 0o400]);
  desk.follow([{ from: { space: 'work', projectId: 'shop' }, to: { space: 'home', projectId: 'shop-2' } }]);
  expect([(await desk.list('work', 'shop')).length, (await desk.list('home', 'shop-2')).map((d) => d.id), (await desk.list('work', 'garden')).map((d) => d.id)]).toEqual([0, [menu.id], [other.id]]);
  desk.remove('home', menu.id);
  expect(existsSync(join(folder, 'papers', menu.id))).toBe(false);
});

test('a project counts as moved only when all of it went to one place', () => {
  const at = (path: string, space: string, projectId = 'shop') => ({ path, space, projectId });
  expect(movesBetween([at('/a', 'work'), at('/b', 'work')], [at('/a', 'home'), at('/b', 'home')])).toEqual([{ from: { space: 'work', projectId: 'shop' }, to: { space: 'home', projectId: 'shop' } }]);
  for (const after of [[at('/a', 'home'), at('/b', 'work')], [at('/a', 'home')], [], [at('/a', 'work'), at('/b', 'work')]]) expect(movesBetween([at('/a', 'work'), at('/b', 'work')], after)).toEqual([]);
});
