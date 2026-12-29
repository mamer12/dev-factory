/**
 * Follow-up questions. There is no supported way to talk into a Claude Code session that another program
 * is running, so a question goes to a forked copy: same memory, new conversation. The copy has no tools
 * and is never saved, so it cannot change a project and leaves no trace. The original does not see it.
 */
import { existsSync } from 'node:fs';
import { query, type Options, type Query, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AskEvent } from '../shared/types.ts';
import { Inbox } from './inbox.ts';
import type { AskTarget } from './office.ts';
import { redact, RedactedStream } from '../shared/text.ts';

export const MAX_QUESTION = 2000;
const IDLE_CLOSE_MS = 10 * 60_000;
const MAX_OPEN = 2;
/** With these set, Claude Code would bill the API instead of the Claude login. Same rule as zagent. */
const BILLING_KEYS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'] as const;

/** With these set, the conversation's memory would go to another company or server than Anthropic. */
const OTHER_PROVIDERS = ['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_USE_ANTHROPIC_AWS', 'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD', 'CLAUDE_CODE_USE_MANTLE', 'CLAUDE_CODE_USE_GATEWAY'] as const;

/** Billed to the Claude login. Anything else would be an API key somewhere in Claude Code's own settings. */
export const LOGIN: ReadonlySet<string> = new Set(['none', 'oauth']);

export function whyNot(env: NodeJS.ProcessEnv): string | null {
  const key = BILLING_KEYS.find((k) => env[k]);
  if (key) return `${key} is set, so this would be billed to the API instead of your Claude login. Unset it and start again.`;
  const base = env['ANTHROPIC_BASE_URL'];
  const elsewhere = base && (!URL.canParse(base) || !/(^|\.)anthropic\.com$/.test(new URL(base).hostname)) ? 'ANTHROPIC_BASE_URL' : OTHER_PROVIDERS.find((k) => env[k]);
  return elsewhere ? `${elsewhere} is set, so this would be sent somewhere other than Anthropic. Unset it and start again.` : null;
}

const RULES = [
  'You are a copy of this conversation, opened by its owner from a small office app to ask a follow-up question.',
  'The original conversation carries on without you and will not see this exchange. You have no tools here.',
  'Answer from what you already know in at most five short sentences of plain, everyday words. No code, no file paths, no secrets.',
  'If you do not know, or if the work would have to be done by the original, say so. Never claim to have done or passed on anything.',
].join(' ');

export type RunQuery = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query;

interface Talk { inbox: Inbox; run: Query; replies: AsyncIterator<SDKMessage>; busy: boolean; timer: NodeJS.Timeout | null; lastUsed: number; costSoFar: number }

export class FollowUps {
  readonly #talks = new Map<string, Talk>();
  readonly #start: RunQuery;
  readonly #env: NodeJS.ProcessEnv;

  constructor(start: RunQuery = query, env: NodeJS.ProcessEnv = process.env) {
    this.#start = start;
    this.#env = env;
  }

  async *ask(target: AskTarget, question: string): AsyncGenerator<AskEvent> {
    const refusal = whyNot(this.#env);
    if (refusal) { yield { type: 'error', message: refusal }; return; }
    if (!existsSync(target.cwd)) { yield { type: 'error', message: 'The project folder of this agent is gone, so its memory cannot be opened.' }; return; }
    const existing = this.#talks.get(target.agent.id);
    if (existing?.busy) { yield { type: 'error', message: 'Still answering your last question.' }; return; }
    if (!existing && !this.#makeRoom()) { yield { type: 'error', message: 'Two other conversations are still answering. Try again when one is done.' }; return; }
    const talk = existing ?? this.#open(target);
    const viaLead = target.helperTask !== null;
    yield { type: 'started', answeredBy: viaLead ? target.leadName : target.agent.name, mode: viaLead ? 'via_lead' : 'copy' };
    talk.busy = true;
    if (talk.timer) clearTimeout(talk.timer);
    let ended = false;
    try {
      talk.inbox.push(viaLead ? `About the helper you gave this task: "${target.helperTask}". ${question}` : question);
      yield* this.#replies(talk);
      ended = true;
    } catch (error) {
      console.error('[follow-up]', error);
      yield { type: 'error', message: 'The copy stopped before it could answer. The details are in the terminal.' };
    } finally {
      talk.busy = false;
      talk.lastUsed = Date.now();
      if (ended) talk.timer = setTimeout(() => this.close(target.agent.id), IDLE_CLOSE_MS).unref();
      else this.close(target.agent.id); // failed, or the browser went away mid-answer: stop spending
    }
  }

  async *#replies(talk: Talk): AsyncGenerator<AskEvent> {
    let spoke = false;
    const safe = new RedactedStream();
    for (;;) {
      const { value, done } = await talk.replies.next();
      if (done) throw new Error('conversation ended without a result');
      if (value.type === 'stream_event' && value.event.type === 'content_block_delta' && value.event.delta.type === 'text_delta') {
        spoke = true;
        const text = safe.push(value.event.delta.text);
        if (text) yield { type: 'text', text };
      }
      if (value.type !== 'result') continue;
      const rest = safe.end();
      if (rest) yield { type: 'text', text: rest };
      if (value.is_error || value.subtype !== 'success') {
        const why = value.subtype === 'success' ? value.result : value.errors.join('; ');
        console.error('[follow-up]', value.subtype, why);
        yield { type: 'error', message: `Claude could not answer: ${redact(why).slice(0, 200) || value.subtype}` };
        return;
      }
      if (!spoke && value.result) yield { type: 'text', text: redact(value.result) };
      const { input_tokens, cache_read_input_tokens, cache_creation_input_tokens } = value.usage;
      const costUsd = Math.max(0, value.total_cost_usd - talk.costSoFar); // the SDK reports a running total
      talk.costSoFar = value.total_cost_usd;
      yield { type: 'done', costUsd, tokensRead: input_tokens + (cache_read_input_tokens ?? 0) + (cache_creation_input_tokens ?? 0) };
      return;
    }
  }

  #open(target: AskTarget): Talk {
    const inbox = new Inbox();
    const run = this.#start({
      prompt: inbox,
      options: {
        resume: target.sessionId,
        forkSession: true,
        persistSession: false,
        cwd: target.cwd,
        ...(target.model ? { model: target.model } : {}),
        tools: [],
        mcpServers: {},
        strictMcpConfig: true,
        settingSources: [],
        permissionMode: 'dontAsk',
        includePartialMessages: true,
        systemPrompt: { type: 'preset', preset: 'claude_code', append: RULES },
        stderr: (line) => console.error('[claude]', line.trimEnd()),
      },
    });
    const talk: Talk = { inbox, run, replies: run[Symbol.asyncIterator](), busy: false, timer: null, lastUsed: Date.now(), costSoFar: 0 };
    this.#talks.set(target.agent.id, talk);
    return talk;
  }

  #makeRoom(): boolean {
    if (this.#talks.size < MAX_OPEN) return true;
    const idle = [...this.#talks].filter(([, t]) => !t.busy).sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
    if (!idle) return false;
    this.close(idle[0]);
    return true;
  }

  close(agentId: string): void {
    const talk = this.#talks.get(agentId);
    if (!talk) return;
    if (talk.timer) clearTimeout(talk.timer);
    this.#talks.delete(agentId);
    talk.inbox.close();
    talk.run.close();
  }

  closeAll(): void {
    for (const id of [...this.#talks.keys()]) this.close(id);
  }
}
