import { expect, test } from 'vitest';
import { factsFrom } from '../server/adapter/transcript.ts';
import { fakeHome, MINUTE, NOW, said, SECOND, SESSION } from './fixture.ts';

const CWD = '/work/shop';

test('reads model, last tool, memory size and title from a main session', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6', 'Edit', 52_000), { type: 'custom-title', customTitle: 'Fix the till' }]);
  const [session] = await home.source().sessions(0);
  expect(session).toMatchObject({ id: SESSION, cwd: CWD, model: 'claude-opus-5-6', lastTool: 'Edit', memoryTokens: 52_000, title: 'Fix the till', live: null });
});

test('never returns prompts, commands or answers', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6', 'Bash'), said('claude-opus-5-6')]);
  home.helper(CWD, 'a1', { agentType: 'Explore', description: 'Look around' }, { rows: [said('claude-haiku-5-5', 'Bash')] });
  const source = home.source();
  const sessions = await source.sessions(0);
  const helpers = await source.subagents(sessions[0]!);
  expect(JSON.stringify([sessions, helpers])).not.toContain('SECRET');
});

test('knows a running session is busy, and ignores files left by a crashed one', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6')]);
  home.running(10, { sessionId: SESSION, status: 'busy', cwd: CWD }, false);
  expect((await home.source().sessions(0))[0]?.live).toBeNull();
  home.running(11, { sessionId: SESSION, status: 'busy', cwd: CWD });
  expect((await home.source().sessions(0))[0]?.live).toBe('busy');
});

test('leaves out old sessions unless they are still running', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6')], { at: NOW - 90 * MINUTE });
  expect(await home.source().sessions(NOW - 60 * MINUTE)).toHaveLength(0);
  home.running(12, { sessionId: SESSION, status: 'idle', cwd: CWD });
  expect(await home.source().sessions(NOW - 60 * MINUTE)).toHaveLength(1);
});

test('uses the folder a session moved to, not the one it started in', async () => {
  const home = fakeHome();
  home.session('/work/new home', [{ type: 'user', cwd: '/scratch/tmp' }, said('claude-opus-5-6')]);
  home.note({ cliSessionId: SESSION, cwd: '/scratch/tmp', title: 'Moved' });
  const source = home.source();
  expect((await source.sessions(0))[0]?.cwd).toBe('/work/new home');
  expect((await source.projects())[0]).toMatchObject({ cwd: '/work/new home', sessionCount: 1 });
});

test('takes the title and the need for an answer from the desktop app', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6')]);
  home.note({ cliSessionId: SESSION, cwd: CWD, title: 'Till repair', postTurnSummary: { status_category: 'blocked', status_detail: 'pick a colour', needs_action: 'Pick one' } });
  expect((await home.source().sessions(0))[0]).toMatchObject({ title: 'Till repair', summary: 'pick a colour', needsAnswer: true });
});

test('reads helpers, who started them, and nested workflow helpers', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6')]);
  home.helper(CWD, 'boss', { agentType: 'shop-team:backend-principal', description: 'Build it', model: 'opus' }, { rows: [said('claude-opus-5-5', 'Agent')] });
  home.helper(CWD, 'kid', { agentType: 'Explore', description: 'Find it', parentAgentId: 'boss', model: 'haiku' });
  home.helper(CWD, 'flow', { agentType: 'workflow-subagent', workflowPhase: 'Review' }, { run: 'wf_1' });
  const source = home.source();
  const helpers = await source.subagents((await source.sessions(0))[0]!);
  const byId = Object.fromEntries(helpers.map((h) => [h.id, h]));
  expect(byId.boss).toMatchObject({ parentId: null, model: 'claude-opus-5-5', lastTool: 'Agent', finished: false });
  expect(byId.kid).toMatchObject({ parentId: 'boss', model: 'haiku' });
  expect(byId.flow).toMatchObject({ description: 'Review' });
});

test('a finished helper that is resumed counts as working again', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6')]);
  home.helper(CWD, 'done', { finished: true }, { at: NOW, metaAt: NOW - 5 * SECOND });
  home.helper(CWD, 'back', { finished: true }, { at: NOW, metaAt: NOW - 5 * MINUTE });
  const source = home.source();
  const helpers = await source.subagents((await source.sessions(0))[0]!);
  expect(helpers.find((h) => h.id === 'done')).toMatchObject({ finished: true, finishedAt: NOW - 5 * SECOND });
  expect(helpers.find((h) => h.id === 'back')).toMatchObject({ finished: false, finishedAt: null });
});

test('survives damaged, half-written and unexpected files', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6', 'Read'), '{"type":"assistant","message":{"mod', 'null', '[]', '{"type":"assistant","message":7}']);
  home.helper(CWD, 'bad', '{"agentType": "Expl');
  home.helper(CWD, 'odd', { agentType: 5, description: ['x'], finished: 'yes' });
  const source = home.source();
  const sessions = await source.sessions(0);
  expect(sessions[0]).toMatchObject({ model: 'claude-opus-5-6', lastTool: 'Read' });
  expect(await source.subagents(sessions[0]!)).toMatchObject([{ id: 'odd', agentType: null, description: '', finished: false }]);
});

test('finds the model even when huge lines follow it', async () => {
  const home = fakeHome();
  home.session(CWD, [said('claude-opus-5-6', 'Edit'), { type: 'api-request-blob', message: 'x'.repeat(700_000) }]);
  expect((await home.source().sessions(0))[0]?.model).toBe('claude-opus-5-6');
});

test('works on a computer without any Claude Code files', async () => {
  const source = fakeHome().source();
  expect(await source.sessions(0)).toEqual([]);
  expect(await source.projects()).toEqual([]);
});

test('skips made-up model names used for error messages', () => {
  expect(factsFrom([JSON.stringify(said('claude-opus-5-6', 'Edit')), JSON.stringify(said('<synthetic>'))])).toMatchObject({ model: 'claude-opus-5-6' });
});
