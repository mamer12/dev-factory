import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { whyNot } from './followup.ts';

const MANAGED = '/etc/claude-code/managed-settings.json';

/** Claude Code's settings can set variables too. Only those are looked at, and only to see who would be paid and where it would go. */
export function whyNotHere(cwd: string, claudeFolder = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')): string | null {
  for (const path of [MANAGED, join(claudeFolder, 'settings.json'), join(cwd, '.claude', 'settings.json'), join(cwd, '.claude', 'settings.local.json')]) {
    let env: unknown;
    try { env = (JSON.parse(readFileSync(path, 'utf8')) as { env?: unknown } | null)?.env; } catch { continue; } // most folders have none, and Claude Code skips a broken one too
    const refusal = typeof env === 'object' && env !== null ? whyNot(env as NodeJS.ProcessEnv) : null;
    if (refusal) return `In Claude Code's settings, ${refusal}`;
  }
  return null;
}
