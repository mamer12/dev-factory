import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ClaudeCodeSource } from '../server/adapter/claude-code.ts';

export const SESSION = '11111111-2222-4333-8444-555555555555';
export const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);
export const SECOND = 1000;
export const MINUTE = 60 * SECOND;

/** A made-up ~/.claude in a temporary folder. No real agent data is ever used in tests. */
export function fakeHome() {
  const root = mkdtempSync(join(tmpdir(), 'diwan-test-'));
  const claudeDir = join(root, 'claude');
  const desktopDir = join(root, 'desktop');
  const alive = new Set<number>();
  const slug = (cwd: string): string => cwd.replace(/[^A-Za-z0-9]/g, '-');
  const write = (path: string, body: string, at: number = NOW): string => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    utimesSync(path, at / 1000, at / 1000);
    return path;
  };
  const lines = (rows: readonly unknown[]): string => rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n');
  return {
    root,
    source: () => new ClaudeCodeSource({ claudeDir, desktopDir, isOurs: () => false, isAlive: (pid) => alive.has(pid), ignore: /claude-mem-observer/ }),
    session: (cwd: string, rows: readonly unknown[], { id = SESSION, at = NOW } = {}) =>
      write(join(claudeDir, 'projects', slug(cwd), `${id}.jsonl`), lines([{ type: 'user', cwd, message: { content: 'SECRET PROMPT' } }, ...rows]), at),
    helper: (cwd: string, id: string, meta: unknown, { at = NOW, metaAt, rows = [], session = SESSION, run = "" }: { at?: number; metaAt?: number; rows?: readonly unknown[]; session?: string; run?: string } = {}) => {
      const dir = join(claudeDir, 'projects', slug(cwd), session, 'subagents', ...(run ? ['workflows', run] : []));
      write(join(dir, `agent-${id}.jsonl`), lines(rows), at);
      write(join(dir, `agent-${id}.meta.json`), typeof meta === 'string' ? meta : JSON.stringify(meta), metaAt ?? at);
    },
    running: (pid: number, row: unknown, isAlive = true) => {
      if (isAlive) alive.add(pid);
      write(join(claudeDir, 'sessions', `${pid}.json`), JSON.stringify(row));
    },
    note: (row: unknown) => write(join(desktopDir, 'acc', 'org', 'local_a.json'), JSON.stringify(row)),
  };
}

export const said = (model: string, tool?: string, tokens = 1000) => ({
  type: 'assistant',
  message: { model, usage: { input_tokens: 10, cache_read_input_tokens: tokens - 10 }, content: tool ? [{ type: 'tool_use', name: tool, input: { command: 'SECRET COMMAND' } }] : [{ type: 'text', text: 'SECRET ANSWER' }] },
});
