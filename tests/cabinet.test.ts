import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import { Cabinets } from '../server/cabinet.ts';

const root = (): { at: (path: string) => string; put: (path: string, body: string) => void } => {
  const dir = mkdtempSync(join(tmpdir(), 'cabinet-'));
  const at = (path: string): string => join(dir, path);
  return { at, put: (path, body) => { mkdirSync(dirname(at(path)), { recursive: true }); writeFileSync(at(path), body); } };
};

test('shows names and one line, never commands, addresses or contents', async () => {
  const { at, put } = root();
  put('claude/CLAUDE.md', 'PRIVATE RULE');
  put('claude/skills/slides/SKILL.md', '---\nname: slides\ndescription: >\n  Makes decks\n  that work\n---\nPRIVATE BODY');
  put('claude/skills/empty/notes.txt', 'x');
  put('claude/agents/writer.md', '---\ndescription: "Writes with password=hunter22"\n---\n');
  put('claude/settings.json', JSON.stringify({ hooks: { Stop: [{ command: 'PRIVATE COMMAND' }], Empty: [] }, enabledPlugins: { 'tea@shop': true }, permissions: { allow: ['PRIVATE A', 'b'], additionalDirectories: ['/x'] }, env: { KEY: 'PRIVATE KEY' } }));
  put('account.json', JSON.stringify({ mcpServers: { calendar: { url: 'https://PRIVATE' } }, oauthAccount: { mail: 'PRIVATE' } }));
  const { everywhere, projects } = await new Cabinets({ claudeDir: at('claude'), accountFile: at('account.json') }).of([]);
  expect(everywhere.map((d) => [d.id, d.cards.map((c) => `${c.name}: ${c.about}`)])).toEqual([
    ['instructions', ['CLAUDE.md: Read at the start of every session']], ['skills', ['slides: Makes decks that work']], ['agents', [expect.stringMatching(/^writer: /)]],
    ['plugins', ['tea: On']], ['connectors', ['calendar: ']], ['hooks', ['Stop: 1 set']], ['permissions', ['2 allowed without asking: ']],
  ]);
  expect(JSON.stringify(everywhere)).not.toMatch(/PRIVATE|hunter22/);
  expect(projects).toEqual([]);
});

test('a project shows only the names of what it has of its own', async () => {
  const { at, put } = root();
  put('shop/CLAUDE.md', 'PRIVATE');
  put('shop/.claude/skills/till/SKILL.md', '---\ndescription: PRIVATE\n---');
  put(`claude/projects/${at('shop').replace(/[^A-Za-z0-9]/g, '-')}/memory/likes-tea.md`, 'PRIVATE');
  const { projects } = await new Cabinets({ claudeDir: at('claude'), accountFile: at('none.json') }).of([{ id: 'shop', name: 'Shop', paths: [at('shop')] }, { id: 'bare', name: 'Bare', paths: [at('nothing')] }]);
  expect(projects.map((p) => [p.name, p.drawers.map((d) => [d.id, d.cards[0]!.name, d.cards[0]!.about])])).toEqual([['Shop', [['instructions', 'CLAUDE.md', ''], ['memory', 'likes tea', ''], ['skills', 'till', '']]]]);
});

test('links, pipes, loops and odd settings neither leak nor stall', async () => {
  const { at, put } = root();
  put('claude/rules/common/style.md', 'x');
  symlinkSync(at('claude/rules'), at('claude/rules/loop'));
  put('claude/agents/real.md', '');
  execFileSync('mkfifo', [at('claude/agents/pipe.md'), at('claude/settings.json')]);
  put('claude/scheduled-tasks/PRIVATE-job/SKILL.md', '---\ndescription: PRIVATE\n---');
  put('work/agents/PRIVATE.md', '');
  put('home/.claude/keep.txt', '');
  symlinkSync(at('work/agents'), at('home/.claude/agents'));
  const { everywhere, projects } = await new Cabinets({ claudeDir: at('claude'), accountFile: at('none.json') }).of([{ id: 'home', name: 'Home', paths: [at('home')] }]);
  expect(everywhere.map((d) => [d.id, d.cards.map((c) => c.name)])).toEqual([['instructions', ['common, style']], ['agents', ['pipe', 'real']], ['schedules', ['1 set up']]]);
  expect(projects).toEqual([]);
  expect(JSON.stringify(everywhere)).not.toContain('PRIVATE');
});

test('memory is left out when another folder shares its place, and settings cannot name built-in things', async () => {
  const { at, put } = root();
  put(`claude/projects/${at('a-b').replace(/[^A-Za-z0-9]/g, '-')}/memory/secret-plan.md`, '');
  put('claude/settings.json', JSON.stringify({ permissions: { toString: ['x'], constructor: ['y'] } }));
  const cabinets = new Cabinets({ claudeDir: at('claude'), accountFile: at('none.json') });
  const mine = [{ id: 'ab', name: 'AB', paths: [at('a-b')] }];
  expect((await cabinets.of(mine)).projects).toHaveLength(1);
  expect(await cabinets.of(mine, [at('a/b')])).toMatchObject({ projects: [], everywhere: [] });
});
