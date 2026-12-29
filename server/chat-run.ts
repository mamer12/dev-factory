/** One conversation with Claude Code that this app runs itself, with its own steps, questions and answers. */
import { randomUUID } from 'node:crypto';
import type { CanUseTool, HookCallback, Options, PermissionResult, PermissionUpdate, Query, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ChatAsk, ChatLine, ChatMode, ChatQuestion, ChatRun as Shown, ChatStatus } from '../shared/types.ts';
import { activityName, roleName, clean, hideSecrets, RedactedStream, undisguised } from '../shared/text.ts';
import { addDid, said } from './adapter/talk.ts';
import { LOGIN, type RunQuery } from './followup.ts';
import { Inbox } from './inbox.ts';

const MOST_LINES = 400;
/** Longer than this cannot be read before a yes, so it is refused and has to come in smaller steps. */
const LONGEST_DETAIL = 100_000;
const LONGEST_RULES = 600;
/** A line that is still being written. The finished one has the same limit. */
const LONGEST_LINE = 24_000;
/** Reading only: nothing here can change a file or run a command. */
const LOOKING = ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Skill', 'TodoWrite', 'AskUserQuestion'];
/** These switch Claude Code to another way of working, which this app does not show. */
const NOT_HERE = ['EnterPlanMode', 'ExitPlanMode', 'EnterWorktree', 'ExitWorktree'];

export interface RunPlan {
  id: string; cwd: string; mode: ChatMode; title: string; model: string | null; agent: string | null;
  /** The most this chat may use before it stops. */
  stopAtUsd?: number;
  /** The earlier conversation to go on with, and whether to leave that one alone and work in a copy. */
  resume: { id: string; asCopy: boolean } | null;
  /** Folders outside the project it may read: one for each document it was handed. */
  papers?: readonly string[];
}
export type Reply = { how: 'once' | 'always' | 'no'; answers?: Readonly<Record<string, string>> };
/** A chat this app runs, whichever tool does the work. */
export interface Runner {
  readonly plan: RunPlan; readonly version: number; readonly lastUsed: number; readonly startedAt: string;
  readonly status: ChatStatus; readonly isBusy: boolean; readonly isClosed: boolean;
  /** You stopped it, and it was closed for that. */ readonly wasStopped?: boolean;
  /** Things it started that go on without it. */ readonly leftRunning?: number;
  /** Why nothing could be sent, or null when all is well. */
  refusal(): Promise<string | null>;
  show(): Shown; say(text: string): void; answer(askId: string, reply: Reply): boolean; stop(): Promise<void>; close(): void;
}
interface Pending { ask: ChatAsk; input: Record<string, unknown>; rules: PermissionUpdate[]; settle: (result: PermissionResult) => void }

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Fields that are shown in words of their own. What a command says about itself is left out: it proves nothing. */
const SHOWN_APART: Readonly<Record<string, readonly string[]>> = {
  apply_patch: ['patchText'], Bash: ['command', 'description', 'dangerouslyDisableSandbox', 'workdir'], Write: ['file_path', 'content'], Edit: ['file_path', 'old_string', 'new_string', 'replace_all'],
};

/** Exactly what would happen, with nothing hidden and nothing disguised. Fields nobody asked for come last, so they cannot push it out of view. */
export function detailOf(tool: string, input: Json): string {
  const known = SHOWN_APART[tool];
  if (!known) return undisguised(JSON.stringify(input, null, 2));
  const rest = Object.entries(input).filter(([key]) => !known.includes(key)).map(([key, value]) => `${/^\w+$/.test(key) ? key : JSON.stringify(key)}: ${JSON.stringify(value)}`);
  const notes = tool !== 'Bash' ? [] : [
    ...(input.dangerouslyDisableSandbox ? ['This runs OUTSIDE the sandbox that protects your computer.'] : []),
    ...(input.workdir === undefined ? [] : [`In the folder ${JSON.stringify(input.workdir)}`]),
  ];
  const first = notes.length ? [...notes, ''] : [];
  const main = tool === 'Bash' ? str(input.command) : tool === 'apply_patch' ? str(input.patchText)
    : tool === 'Write' ? `${str(input.file_path)}\n\n${str(input.content)}`
      : `${str(input.file_path)}\n\nTake out:\n${str(input.old_string)}\n\nPut in:\n${str(input.new_string)}${input.replace_all === true ? '\n\nEverywhere in the file.' : ''}`;
  return undisguised([...first, main, ...(rest.length ? ['', 'Also sent along:', ...rest] : [])].join('\n'));
}

/** A question as it is shown. The agent's own wording may be different, and it only knows that one. */
const shownText = (text: unknown): string => hideSecrets(undisguised(str(text))).slice(0, 2000);

function questionsOf(input: Json): ChatQuestion[] {
  return (Array.isArray(input.questions) ? input.questions.filter(isObject) : []).map((q) => ({
    question: shownText(q.question), header: clean(q.header, 40), many: q.multiSelect === true,
    options: (Array.isArray(q.options) ? q.options.filter(isObject) : []).map((o) => ({ label: shownText(o.label), about: clean(o.description, 300) })),
  }));
}

/** Puts your answers back into the agent's own wording. */
function inOwnWords(input: Json, answers: Readonly<Record<string, string>>): Record<string, string> {
  const questions = Array.isArray(input.questions) ? input.questions.filter(isObject) : [];
  return Object.fromEntries(questions.flatMap((q) => {
    const answer = Object.hasOwn(answers, shownText(q.question)) ? answers[shownText(q.question)]! : null;
    if (answer === null) return [];
    const labels = (Array.isArray(q.options) ? q.options.filter(isObject) : []).map((o) => str(o.label)).filter((label) => shownText(label) !== label);
    return [[str(q.question), labels.reduce((text, label) => text.split(shownText(label)).join(label), answer)]];
  }));
}

/** Only simple "you may do this" rules, and only for as long as this chat is open. */
const forThisChat = (all: readonly PermissionUpdate[] = []): PermissionUpdate[] => all.flatMap((u) => (u.type === 'addRules' && u.behavior === 'allow' ? [{ ...u, destination: 'session' as const }] : []));
const rulesText = (rules: readonly PermissionUpdate[]): string => rules.flatMap((u) => (u.type === 'addRules' ? u.rules : [])).map((r) => (r.ruleContent ? `${r.toolName}: ${r.ruleContent}` : `everything with ${r.toolName}`)).join('\n');

const atTime = (seconds: number): string => new Date(seconds < 1e12 ? seconds * 1000 : seconds).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const BILLED = 'Claude Code is set up with an API key here, so this would be billed to that key and not to your Claude login. It was stopped.';

/** A stop must not hang on an answer that never comes. */
const STOP_WAITS_MS = 6000;
const inTime = <V>(what: Promise<V>): Promise<V | null> => {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([what, new Promise<null>((r) => { timer = setTimeout(() => r(null), STOP_WAITS_MS); })]).finally(() => clearTimeout(timer));
};

export class ChatRun implements Runner {
  readonly plan: RunPlan;
  /** Goes up with every change, so a watcher knows when to look again. */
  version = 0;
  lastUsed = Date.now();
  readonly startedAt = randomUUID();
  readonly #inbox = new Inbox();
  readonly #query: Query;
  /** Nothing is said before it is clear where it would go and who pays. */
  readonly #isHome: Promise<boolean>;
  #isChecked = false;
  /** Goes up when you press stop, so words that were still waiting are not said after it. */
  #stops = 0;
  #lines: ChatLine[] = [];
  #status: ChatStatus = 'ready';
  #trouble = '';
  /** Claude Code says so itself. It stays true while helpers work on after the lead has stopped talking. */
  #isRunning = false;
  #helpers: string[] = [];
  /** Everything it started that still runs. */
  #taskIds: string[] = [];
  #isStopping = false;
  leftRunning = 0;
  wasStopped = false;
  #costUsd = 0;
  #memoryPercent: number | null = null;
  #pending: Pending[] = [];
  #writing: { id: string; stream: RedactedStream } | null = null;
  #isClosed = false;
  readonly #onEnd: () => void;

  constructor(plan: RunPlan, start: RunQuery, onEnd: () => void) {
    this.plan = plan;
    this.#onEnd = onEnd;
    this.#query = start({ prompt: this.#inbox, options: this.#options() });
    this.#isHome = this.#checkAccount();
    void this.#listen();
  }

  #options(): Options {
    const { id, cwd, mode, title, model, agent, resume, stopAtUsd, papers } = this.plan;
    return {
      cwd, title, env: { ...process.env, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' }, includePartialMessages: true, canUseTool: this.#mayI, disallowedTools: [...NOT_HERE, ...(mode === 'look' ? ['mcp__*'] : []), ...(papers ?? []).map((folder) => `Edit(/${folder}/**)`)], // documents are for reading
      ...(resume ? { resume: resume.id, ...(resume.asCopy ? { forkSession: true, sessionId: id } : {}) } : { sessionId: id }),
      ...(model ? { model } : {}), ...(agent ? { agent } : {}), ...(stopAtUsd ? { maxBudgetUsd: stopAtUsd } : {}), ...(papers?.length ? { additionalDirectories: [...papers] } : {}),
      settingSources: ['user', 'project', 'local'],
      permissionMode: mode === 'edit' ? 'acceptEdits' : 'default',
      // Hooks and skills can carry commands of their own, and "only look" means that nothing runs.
      ...(mode === 'look' ? { tools: LOOKING, mcpServers: {}, strictMcpConfig: true, settings: { disableAllHooks: true, disableSkillShellExecution: true } } : { hooks: { PreToolUse: [{ hooks: [this.#sameRules] }] } }),
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      stderr: (line) => console.error('[chat]', hideSecrets(line.trimEnd())),
    };
  }

  /** A helper can be set up to ask less than you chose here. Then it asks anyway. */
  readonly #sameRules: HookCallback = async (input) => {
    const theirs = 'permission_mode' in input ? input.permission_mode : undefined;
    const isFreer = theirs !== undefined && !['default', 'plan', ...(this.plan.mode === 'edit' ? ['acceptEdits'] : [])].includes(theirs);
    return isFreer ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } } : {};
  };

  async #checkAccount(): Promise<boolean> {
    await null; // whoever opened this chat has to have it in hand before it can fail
    try {
      const { apiProvider, apiKeySource } = await this.#query.accountInfo();
      if (apiProvider !== undefined && apiProvider !== 'firstParty') this.#refuse('Claude Code is set up to use another company than Anthropic here, so nothing was sent.');
      else if (apiKeySource !== undefined && !LOGIN.has(apiKeySource)) this.#refuse(BILLED);
    } catch (error) {
      if (this.#isClosed) return false;
      console.error('[chat]', error);
      this.#refuse('Claude Code did not say which account it uses, so nothing was sent. The details are in the terminal.');
    }
    this.#isChecked = true;
    return !this.#isClosed;
  }
  /** Why nothing could be sent, or null when all is well. */
  async refusal(): Promise<string | null> { return (await this.#isHome) ? null : this.#trouble || 'The chat was closed before it began.'; }
  #refuse(why: string): void { this.#fail(why); this.close(); }

  get status(): ChatStatus { return this.#pending.length ? 'asking' : this.#status === 'ready' && this.#isRunning ? 'working' : this.#status; }
  get isBusy(): boolean { return this.status === 'working' || this.status === 'asking'; }
  get isClosed(): boolean { return this.#isClosed; }
  show(): Shown { return { status: this.status, mode: this.plan.mode, lines: this.#lines, ask: this.#pending[0]?.ask ?? null, helpers: this.#helpers, leftRunning: this.leftRunning, costUsd: this.#costUsd, memoryPercent: this.#memoryPercent, trouble: this.#trouble }; }

  #changed(): void { this.version++; this.lastUsed = Date.now(); }
  #add(line: Omit<ChatLine, 'id' | 'at'>): void { this.#lines = [...this.#lines, { ...line, id: randomUUID(), at: Date.now() }].slice(-MOST_LINES); }

  say(text: string): void {
    this.#add({ who: 'you', text: said(text) });
    this.#status = 'working';
    this.#trouble = '';
    const stops = this.#stops;
    void this.#isHome.then((isHome) => { if (isHome && stops === this.#stops) this.#inbox.push(text); });
    this.#changed();
  }

  readonly #mayI: CanUseTool = (tool, input, { signal, title, suggestions, suppressAlwaysAllowRule, toolUseID }) => new Promise((resolve) => {
    if (this.#isStopping) { resolve({ behavior: 'deny', message: 'Stopped by the owner.', interrupt: true }); return; }
    const isQuestion = tool === 'AskUserQuestion';
    const detail = isQuestion ? '' : detailOf(tool, input);
    if (detail.length > LONGEST_DETAIL) {
      this.#lines = addDid(this.#lines, 'Refused something too long to show you', randomUUID(), Date.now());
      this.#changed();
      resolve({ behavior: 'deny', message: 'This is too long for the owner to read before deciding. Do it in smaller steps.' });
      return;
    }
    const wanted = isQuestion || suppressAlwaysAllowRule ? [] : forThisChat(suggestions);
    const always = undisguised(rulesText(wanted));
    const rules = always.length <= LONGEST_RULES ? wanted : []; // never a rule that is not shown whole
    const ask: ChatAsk = {
      id: toolUseID, kind: isQuestion ? 'questions' : 'permission', title: isQuestion ? 'A question for you' : undisguised(title ?? '').slice(0, 300) || `${activityName(tool)} (${undisguised(tool).slice(0, 80)})`,
      detail, always: rules.length ? always : null, questions: isQuestion ? questionsOf(input) : [],
    };
    const settle = (result: PermissionResult): void => { this.#pending = this.#pending.filter((p) => p.ask !== ask); this.#changed(); resolve(result); };
    this.#pending = [...this.#pending, { ask, input, rules, settle }];
    signal.addEventListener('abort', () => settle({ behavior: 'deny', message: 'Stopped.' }), { once: true });
    this.#changed();
  });

  /** Your yes or no counts for the card you saw, never for one that came after it. */
  answer(askId: string, { how, answers = {} }: Reply): boolean {
    const pending = this.#pending.find((p) => p.ask.id === askId);
    if (!pending) return false;
    const { ask, input, rules, settle } = pending;
    if (how === 'no') settle({ behavior: 'deny', message: 'The owner said no. Do not try the same thing another way. Ask what they would like instead.' });
    else if (ask.kind === 'questions') {
      settle({ behavior: 'allow', updatedInput: { ...input, answers: inOwnWords(input, answers) } });
      this.#add({ who: 'you', text: said(Object.values(answers).join('\n')) });
    } else settle({ behavior: 'allow', updatedInput: input, ...(how === 'always' && ask.always !== null ? { updatedPermissions: rules } : {}) });
    this.#changed();
    return true;
  }

  async stop(): Promise<void> {
    if (!this.isBusy && !this.leftRunning) return;
    this.#stops++;
    this.#lines = addDid(this.#lines, 'Stopped by you', randomUUID(), Date.now());
    if (!this.#isChecked) { this.#status = 'ready'; this.#changed(); return; } // Claude has not heard anything yet
    this.#changed();
    for (const p of [...this.#pending]) p.settle({ behavior: 'deny', message: 'Stopped by the owner.', interrupt: true });
    // A gentle stop only reaches the lead. Whatever else runs would go on, and wake the lead again.
    if (this.#taskIds.length) { await this.#stopAll(); return; }
    try {
      const receipt = await this.#query.interrupt();
      if (receipt?.still_queued.length) this.#end(); // words of yours that would still be answered
    } catch (error) { console.error('[chat] Could not stop it gently, so it was closed.', error); this.close(); }
  }

  async #stopAll(): Promise<void> {
    if (this.#isStopping) return;
    this.#isStopping = true;
    try {
      await inTime(Promise.allSettled([this.#query.interrupt(), ...this.#taskIds.map((id) => this.#query.stopTask(id))]));
      // Helpers that were cut off never report what they used, and your limit has to know.
      const usage = await inTime(this.#query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }));
      this.#costUsd = Math.max(this.#costUsd, usage?.session.total_cost_usd ?? 0);
    } catch (error) { if (!this.#isClosed) console.error('[chat] Could not tell what was used.', error); }
    this.#end();
  }

  /** Nothing goes on after this. The chat can, when you write again. */
  #end(): void { this.#status = 'ready'; this.wasStopped = true; this.close(); }

  close(): void {
    if (this.#isClosed) return;
    this.#isClosed = true;
    this.#isRunning = false;
    this.#helpers = [];
    this.leftRunning = 0;
    for (const p of [...this.#pending]) p.settle({ behavior: 'deny', message: 'The chat was closed.' });
    this.#inbox.close();
    this.#query.close();
    this.#changed();
    this.#onEnd();
  }

  #fail(why: string): void { this.#status = 'failed'; this.#trouble = why; this.#changed(); }

  async #listen(): Promise<void> {
    try {
      for await (const message of this.#query) {
        this.#hear(message);
        if (this.#isClosed) return;
      }
      if (!this.#isClosed) { if (this.isBusy) this.#fail('Claude stopped before it was done. Say something to go on.'); this.close(); }
    } catch (error) {
      if (this.#isClosed) return;
      console.error('[chat]', error);
      this.#fail('Claude stopped before it was done. The details are in the terminal.');
      this.close();
    }
  }

  /** Counted from the last answer, without asking Claude anything. */
  async #measure(): Promise<void> {
    try {
      const { percentage } = await this.#query.getContextUsage({ detail: 'summary' });
      if (this.#isClosed || !Number.isFinite(percentage)) return;
      this.#memoryPercent = Math.max(0, Math.round(percentage));
      this.#changed();
    } catch (error) { if (!this.#isClosed) console.error('[chat] Could not tell how full the memory is.', error); }
  }

  #hear(message: SDKMessage): void {
    if (message.type === 'system') {
      if (message.subtype === 'init' && !LOGIN.has(message.apiKeySource)) {
        this.#refuse(BILLED);
      } else if (message.subtype === 'session_state_changed') {
        this.#isRunning = message.state !== 'idle';
        this.#changed();
      } else if (message.subtype === 'background_tasks_changed') {
        const tasks = message.tasks.filter((t) => !t.ambient);
        this.#taskIds = tasks.map((t) => t.task_id);
        this.#helpers = tasks.filter((t) => t.task_type === 'local_agent').map((t) => roleName(t.subagent_type ?? null));
        this.leftRunning = tasks.length - this.#helpers.length;
        this.#changed();
      } else if (message.subtype === 'api_retry') {
        this.#trouble = message.usage_limit ? `Your Claude usage limit is reached. It goes on by itself at ${atTime(message.usage_limit.resets_at)}.` : 'Claude is hard to reach right now. Trying again.';
        this.#changed();
      }
      return;
    }
    if (message.type === 'stream_event') { if (message.parent_tool_use_id === null) this.#stream(message.event); return; }
    if (message.type === 'assistant') { if (message.parent_tool_use_id === null) this.#speak(message.message.content, message.uuid); return; }
    if (message.type !== 'result') return;
    this.#writing = null;
    this.#costUsd = message.total_cost_usd;
    void this.#measure();
    this.#status = 'ready';
    if (message.subtype === 'error_max_budget_usd') { this.#refuse('It stopped at the limit you set. Write again if it may use the same amount once more.'); return; }
    if (message.is_error || message.subtype !== 'success') {
      const why = message.subtype === 'success' ? message.result : message.errors.join('; ');
      const isStopped = this.#lines.at(-1)?.text === 'Stopped by you' || /interrupt|abort/i.test(why);
      if (!isStopped) { console.error('[chat]', message.subtype, hideSecrets(why)); this.#trouble = `Claude could not finish: ${hideSecrets(why).slice(0, 300) || message.subtype}`; }
    }
    this.#changed();
  }

  /** Words as they come in. The finished message takes their place. */
  #stream(event: Extract<SDKMessage, { type: 'stream_event' }>['event']): void {
    if (event.type === 'content_block_start' && event.content_block.type === 'text') this.#writing = { id: randomUUID(), stream: new RedactedStream(hideSecrets) };
    if (event.type !== 'content_block_delta' || event.delta.type !== 'text_delta' || !this.#writing) return;
    this.#status = 'working';
    this.#trouble = '';
    const { id, stream } = this.#writing;
    const more = stream.push(event.delta.text);
    const before = this.#lines.find((l) => l.id === id);
    if (!more || (before?.text.length ?? 0) > LONGEST_LINE) return;
    this.#lines = before ? this.#lines.map((l) => (l.id === id ? { ...l, text: l.text + more } : l)) : [...this.#lines, { id, who: 'them', text: more, at: Date.now() }];
    this.#changed();
  }

  #speak(content: readonly unknown[], uuid: string): void {
    this.#status = 'working';
    this.#trouble = '';
    content.filter(isObject).forEach((block, i) => {
      if (block.type === 'text') {
        const text = said(str(block.text));
        const id = this.#writing?.id;
        this.#writing = null;
        const line: ChatLine = { id: id ?? `${uuid}.${i}`, who: 'them', text, at: Date.now() };
        this.#lines = (this.#lines.some((l) => l.id === id) ? this.#lines.map((l) => (l.id === id ? line : l)) : [...this.#lines, line]).filter((l) => l.text);
      }
      if (block.type === 'tool_use') this.#lines = addDid(this.#lines, activityName(str(block.name)), `${uuid}.${i}`, Date.now());
    });
    this.#lines = this.#lines.slice(-MOST_LINES);
    this.#changed();
  }
}
