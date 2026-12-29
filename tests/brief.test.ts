import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { branchName, Briefs, type GitFolder, savedBetween } from '../server/brief.ts';

const all = (path: string): GitFolder => ({ path, ownBranch: false });

/** A small real repository with fixed dates. */
function repo(): { path: string; run: (args: string[], day?: number) => void } {
  const path = mkdtempSync(join(tmpdir(), 'brief-'));
  const run = (args: string[], day = 1): void => {
    const date = `2026-01-0${day}T10:00:00Z`;
    execFileSync('git', ['-C', path, '-c', 'user.name=T', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, stdio: 'ignore' });
  };
  run(['init', '-b', 'main']);
  writeFileSync(join(path, 'a.txt'), 'one');
  run(['add', '.']);
  run(['commit', '-m', 'feat: first page'], 1);
  return { path, run };
}

test('tells the newest branch, the open branch, recent changes and unsaved work', async () => {
  const { path, run } = repo();
  run(['checkout', '-b', 'feature/new-door']);
  writeFileSync(join(path, 'a.txt'), 'two');
  run(['commit', '-am', 'feat: new door'], 3);
  run(['checkout', 'main']);
  writeFileSync(join(path, 'a.txt'), 'three');
  const brief = await new Briefs().of([all(path)]);
  expect(brief.latest?.name).toBe('feature/new-door');
  expect(brief.current).toBe('main');
  expect(brief.unsaved).toBe(1);
  expect(brief.changes.map((c) => c.what)).toEqual(['feat: new door', 'feat: first page']);
});

test('a copy that belongs to another space only tells about its own branch', async () => {
  const { path, run } = repo();
  run(['checkout', '-b', 'other-space']);
  writeFileSync(join(path, 'a.txt'), 'two');
  run(['commit', '-am', 'feat: private plan'], 3);
  run(['checkout', 'main']);
  const own = { path, ownBranch: true };
  const brief = await new Briefs().of([own]);
  expect([brief.latest?.name, ...brief.changes.map((c) => c.what)]).toEqual(['main', 'feat: first page']);
  const [from, to] = [Date.UTC(2026, 0, 2), Date.UTC(2026, 0, 4)];
  expect((await savedBetween(all(path), from, to)).changes.map((c) => c.what)).toEqual(['feat: private plan']);
  expect((await savedBetween(own, from, to)).total).toBe(0);
  run(['checkout', '--detach']);
  expect((await new Briefs().of([own])).latest).toBeNull();
});

test('hides secrets and addresses in commit titles', async () => {
  const { path, run } = repo();
  run(['commit', '--allow-empty', '-m', 'chore: password=hunter22 for someone@example.test'], 2);
  const [latest] = (await new Briefs().of([all(path)])).changes;
  expect(latest!.what).not.toMatch(/hunter22|someone@/);
});

test('does not run a project’s own file watcher', async () => {
  const { path, run } = repo();
  const trap = join(path, 'ran');
  run(['config', 'core.fsmonitor', `touch ${trap}`]);
  await new Briefs().of([all(path)]);
  expect(() => execFileSync('test', ['-e', trap])).toThrow();
});

test('a folder without git gives an empty brief', async () => {
  expect(await new Briefs().of([all(mkdtempSync(join(tmpdir(), 'plain-')))])).toEqual({ latest: null, current: '', unsaved: 0, changes: [] });
  expect((await new Briefs().of([])).latest).toBeNull();
});

test('branch names keep their slashes but not secrets or markup', () => {
  expect(branchName('feature/CP-12/new_door.v2\n')).toBe('feature/CP-12/new_door.v2');
  expect(branchName('fix/<img src=x>')).toBe('fix/');
  expect(branchName('try/ghp_abcdefghijklmnop1234')).toBe('[hidden]');
});
