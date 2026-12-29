import { mkdirSync } from 'node:fs';
import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { PlanUse } from '../shared/types.ts';
import { type RunQuery, whyNot } from './followup.ts';
import { homeFolder } from './keep.ts';

const FRESH_FOR = 5 * 60_000;
const TOO_LONG_MS = 20_000;
const NOTHING: PlanUse = { windows: [] };
const silence: AsyncIterable<SDKUserMessage> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) };

interface Window { utilization: number | null; resets_at: string | null }
function read(id: 'hours' | 'week', window: Window | null | undefined): PlanUse['windows'] {
  if (typeof window?.utilization !== 'number' || !Number.isFinite(window.utilization)) return [];
  const resetsAt = Date.parse(window.resets_at ?? '');
  return [{ id, percent: Math.min(100, Math.max(0, Math.round(window.utilization))), resetsAt: Number.isNaN(resetsAt) ? null : resetsAt }];
}

/** How much of the Claude plan is used. Claude Code asks Anthropic for it with your login. Nothing is said to Claude, so it costs nothing. */
export class Meters {
  #kept: { at: number; use: Promise<PlanUse> } | null = null;
  constructor(private readonly start: RunQuery = query, private readonly env: NodeJS.ProcessEnv = process.env, private readonly folder = homeFolder()) {}

  plan(now = Date.now()): Promise<PlanUse> {
    if (this.#kept && now - this.#kept.at < FRESH_FOR) return this.#kept.use;
    // A plan that cannot be read shows no meter. It is never a guess.
    const use = this.#ask().catch((error: unknown) => { console.error('[meters]', error); return NOTHING; });
    this.#kept = { at: now, use };
    return use;
  }

  async #ask(): Promise<PlanUse> {
    if (whyNot(this.env)) return NOTHING; // billed or sent elsewhere, so there is no plan to measure
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    const run = this.start({ prompt: silence, options: { cwd: this.folder, persistSession: false, mcpServers: {}, strictMcpConfig: true, settingSources: [], settings: { disableAllHooks: true }, tools: [] } });
    let timer: NodeJS.Timeout | undefined;
    try {
      const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Claude Code took too long to tell how much is used.')), TOO_LONG_MS); });
      const { rate_limits: limits } = await Promise.race([run.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }), late]);
      return limits ? { windows: [...read('hours', limits.five_hour), ...read('week', limits.seven_day)] } : NOTHING;
    } finally { clearTimeout(timer); run.close(); }
  }
}
