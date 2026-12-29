import { expect, test } from 'vitest';
import { agentFile, agentSlug, LONGEST_AGENT, RIGHTS } from '../shared/agent-file.ts';
import { PACKS } from '../shared/packs.ts';
import { teamOf } from '../shared/team.ts';
import { MAY } from '../web/src/ui/words.ts';

test.each(PACKS.map((p) => [p.name, p] as const))('%s has a full team that can be saved as it is', (_, pack) => {
  const team = teamOf(pack);
  expect(team.map((a) => a.name)).toEqual(pack.team);
  expect(new Set(team.map((a) => agentSlug(a.name))).size).toBe(team.length);
  for (const a of team) {
    expect(agentSlug(a.name)).not.toBe('');
    expect(a.name.length).toBeLessThanOrEqual(LONGEST_AGENT.name);
    expect(a.about.length).toBeLessThanOrEqual(LONGEST_AGENT.about);
    expect(a.instructions.length).toBeLessThanOrEqual(LONGEST_AGENT.instructions);
    expect(a.instructions).toContain('Never send, publish, pay, sign or delete');
  }
});

const pack = (id: string) => PACKS.find((p) => p.id === id)!;
const file = (id: string, name: string, isEverywhere = false): string => agentFile(teamOf(pack(id), isEverywhere).find((a) => a.name === name)!);

test('everyone gets exactly the tools the page names, and nobody gets all of them', () => {
  expect(file('accounting', 'Checker')).toMatch(/^tools: Read, Glob, Grep, WebSearch, WebFetch$/m);
  expect(file('accounting', 'Bookkeeper')).toMatch(/^tools: .*Write, Edit$/m);
  expect(file('software', 'Builder')).toMatch(/^tools: .*Write, Edit, Bash$/m);
  const all = PACKS.flatMap((p) => teamOf(p));
  expect(all.every((a) => agentFile(a).includes('\ntools: '))).toBe(true);
  expect(new Set(all.filter((a) => a.may === 'run').map((a) => a.name))).toEqual(new Set(['Builder', 'Tester']));
});

test('careful fields leave the last word to a professional, and so does everyone who helps everywhere', () => {
  expect(file('accounting', 'Bookkeeper')).toContain('qualified person');
  expect(file('software', 'Builder')).not.toContain('qualified person');
  expect(file('sales', 'Researcher', true)).toContain('qualified person');
  expect(file('sales', 'Researcher', true)).not.toContain('Sales');
});

test('what a helper may do is named in full, the web included', () => {
  const TOOL_WORDS = { WebFetch: 'web', Write: 'writes', Bash: 'commands' } as const;
  for (const may of RIGHTS.filter((r) => r !== 'all')) {
    const tools = /^tools: (.+)$/m.exec(agentFile({ name: 'A helper', about: 'x', instructions: 'x', may }))![1]!.split(', ');
    for (const [tool, word] of Object.entries(TOOL_WORDS)) expect([may, word, MAY[may].includes(word)]).toEqual([may, word, tools.includes(tool)]);
  }
});
