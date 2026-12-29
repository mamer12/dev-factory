import { expect, test } from 'vitest';
import { inline, markdown } from '../web/src/markdown.ts';
import { findSkills } from '../web/src/skills.ts';

test('reads headings, lists, code and tables', () => {
  expect(markdown('## Plan\n\nFirst **bold** and `code`.\nSame part.\n\n1. One\n   more of one\n2. Two\n  - Inside\n\n```ts\nconst a = "<b>";\n\n# not a heading\n```\n| A | B |\n|---|:-:|\n| 1 | *2* |\n\n---\n> Said')).toEqual([
    { kind: 'heading', level: 2, inner: [{ kind: 'text', text: 'Plan' }] },
    { kind: 'paragraph', inner: [{ kind: 'text', text: 'First ' }, { kind: 'strong', inner: [{ kind: 'text', text: 'bold' }] }, { kind: 'text', text: ' and ' }, { kind: 'code', text: 'code' }, { kind: 'text', text: '.\nSame part.' }] },
    { kind: 'list', items: [{ depth: 0, number: '1.', inner: [{ kind: 'text', text: 'One\nmore of one' }] }, { depth: 0, number: '2.', inner: [{ kind: 'text', text: 'Two' }] }, { depth: 1, number: '', inner: [{ kind: 'text', text: 'Inside' }] }] },
    { kind: 'code', text: 'const a = "<b>";\n\n# not a heading' },
    { kind: 'table', head: [[{ kind: 'text', text: 'A' }], [{ kind: 'text', text: 'B' }]], rows: [[[{ kind: 'text', text: '1' }], [{ kind: 'em', inner: [{ kind: 'text', text: '2' }] }]]] },
    { kind: 'line' },
    { kind: 'quote', inner: [{ kind: 'text', text: 'Said' }] },
  ]);
});

test('only links to web pages can be clicked', () => {
  expect(inline('[a](https://shop.example/x) [b](javascript:alert(1)) [c](src/app.ts) data:text/html,x')).toEqual([
    { kind: 'link', url: 'https://shop.example/x', text: 'a' }, { kind: 'text', text: ' ' }, { kind: 'code', text: 'b' }, { kind: 'text', text: ') ' }, { kind: 'code', text: 'c' }, { kind: 'text', text: ' data:text/html,x' },
  ]);
  expect(inline('See https://shop.example/a.')).toEqual([{ kind: 'text', text: 'See ' }, { kind: 'link', url: 'https://shop.example/a', text: 'https://shop.example/a' }, { kind: 'text', text: '.' }]);
});

test('text that is still coming in, and odd text, is read quickly', () => {
  expect(markdown('```\nhalf')).toEqual([{ kind: 'code', text: 'half' }]);
  expect(markdown('**half')).toEqual([{ kind: 'paragraph', inner: [{ kind: 'text', text: '**half' }] }]);
  expect(markdown('')).toEqual([]);
  const from = performance.now();
  for (const odd of ['*', '**', '`', '[', '[a](', '|', '| - ', '> ', '  - ', '#', ' ']) markdown(odd.repeat(24_000 / odd.length));
  expect(performance.now() - from).toBeLessThan(3000);
});

test('finds a skill by the start of its name first', () => {
  const skill = (name: string, about = ''): { name: string; about: string; hint: string } => ({ name, about, hint: '' });
  const all = [skill('write-menu'), skill('team:menu'), skill('menu'), skill('price', 'Prices for a menu'), skill('other')];
  expect(findSkills(all, 'MENU').map((s) => s.name)).toEqual(['menu', 'team:menu', 'write-menu', 'price']);
  expect(findSkills(all, '')).toHaveLength(5);
});
