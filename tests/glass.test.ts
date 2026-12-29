import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const css = readFileSync(new URL('../web/src/glass.css', import.meta.url), 'utf8');
const style = readFileSync(new URL('../web/src/style.css', import.meta.url), 'utf8');
const light = (hex: string, part: number): number => {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = (Number.parseInt(hex.slice(i, i + 2), 16) / 255) * part; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (ink: string, paper: string, part: number): number => (light(paper, part) + 0.05) / (light(ink, 1) + 0.05);

test('text on glass can be read even when everything behind it is black', () => {
  const part = Number(/--glass-part: (\d+)%/.exec(css)![1]) / 100;
  const soft = /--glass-soft-ink: (#\w{6})/.exec(css)![1]!;
  const story = /\[data-style='story'\] \{([^}]*)\}/.exec(style)![1]!;
  const papers = ['#ffffff', /--paper: (#\w{6})/.exec(story)![1]!];
  for (const paper of papers) for (const ink of [soft, '#1c2130', /--ink: (#\w{6})/.exec(story)![1]!]) expect([paper, ink, contrast(ink, paper, part) >= 4.5]).toEqual([paper, ink, true]);
});
