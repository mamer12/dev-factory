/** One conversation in OpenCode that this app runs itself. The same rules, questions and answers as with Claude Code. */
import { randomUUID } from 'node:crypto';
import type { ChatAsk, ChatLine, ChatMode, ChatRun as Shown, ChatStatus } from '../shared/types.ts';
import { activityName, clean, hideSecrets, RedactedStream, undisguised } from '../shared/text.ts';
import { addDid, said } from './adapter/talk.ts';
import { toolWord } from './adapter/tool-records.ts';
import { detailOf, type Reply, type Runner, type RunPlan } from './chat-run.ts';
import { isFreeEdit, isFreeSearch, isTender, PATCH } from './guard.ts';
import { companiesIn, isObject, type Launch, type Link, list, num, str } from './open-code.ts';

type Json = Record<string, unknown>;
export interface Rule { permission: string; pattern: string; action: 'allow' | 'ask' | 'deny' }
const rule = (action: Rule['action'], permission: string, pattern = '*'): Rule => ({ permission, pattern, action });

const MOST_LINES = 400;
const LONGEST_DETAIL = 100_000;
const LONGEST_RULES = 600;
const LONGEST_LINE = 24_000;
/** Most models here are paid by use, so one message can never cost more than this without you. */
export const MOST_PER_MESSAGE_USD = 5;
/** Files that hold secrets. */
const SECRETS = ['*.env', '*.env.*'];

/**
 * What it may do. The last one that fits counts. Helpers would not keep these rules, so there are none.
 * Edits and searches are always asked about, because only this app looks at every file they touch. Harmless ones are answered here.
 */
export function rulesFor(mode: ChatMode): Rule[] {
  const reading = ['read', 'glob', 'list', 'todowrite', 'question'].map((p) => rule('allow', p));
  const secrets = SECRETS.map((pattern) => rule('ask', 'read', pattern));
  if (mode === 'look') return [rule('deny', '*'), ...reading, rule('ask', 'grep'), rule('allow', 'webfetch'), rule('allow', 'websearch'), ...secrets];
  return [rule('ask', '*'), ...reading, ...secrets, rule('ask', 'external_directory'), rule('deny', 'task')];
}

const WANTS: Readonly<Record<string, string>> = {
  bash: 'It wants to run a command', edit: 'It wants to change a file', read: 'It wants to read a file that may hold secrets', external_directory: 'It wants to go outside the folder of this project',
  grep: 'It wants to search all files, also ones that may hold secrets', webfetch: 'It wants to open a web page', websearch: 'It wants to search the web', skill: 'It wants to use a skill', doom_loop: 'It keeps doing the same thing. Let it go on?',
};
/** Claude Code's names for the same fields, so both are shown the same way. */
const NAMES: Readonly<Record<string, string>> = { filePath: 'file_path', oldString: 'old_string', newString: 'new_string', replaceAll: 'replace_all' };
const sameNames = (input: Json): Json => Object.fromEntries(Object.entries(input).map(([key, value]) => [NAMES[key] ?? key, value]));
/** One yes never covers a second one of these: a command can always do more than its first words say. */
const EVERY_TIME = ['bash', 'read', 'grep', 'doom_loop'];
const HINTS = 'When you search with grep, always give include with the kinds of files, such as *.ts or *.{ts,md}. Otherwise the owner has to be asked each time. Start every shell command with a program. A line that begins with a redirect, export or declare is not run.';
const keyOf = (messageId: unknown, callId: unknown): string => `${str(messageId)} ${str(callId)}`;

interface Model { providerID: string; modelID: string }
interface Pending { ask: ChatAsk; permission: string; always: readonly string[]; /** The command as it was shown. */ command?: string; /** The agent's own words of each answer, in its order. */ questions: Json[] }
const shownText = (text: unknown): string => hideSecrets(undisguised(str(text))).slice(0, 2000);
const isSame = (theirs: unknown, ours: readonly Rule[]): boolean => {
  const last = list(theirs).slice(-ours.length);
  return last.length === ours.length && ours.every((r, i) => last[i]!.permission === r.permission && last[i]!.pattern === r.pattern && last[i]!.action === r.action);
};

export class OpenRun implements Runner {
  readonly plan: RunPlan;
  version = 0;
  lastUsed = Date.now();
  readonly startedAt = randomUUID();
  readonly #link: Link;
  readonly #onEnd: () => void;
  /** How much the model can keep in mind, in tokens. */
  readonly #room: number;
  readonly #model: Model;
  #lines: ChatLine[] = [];
  #status: ChatStatus = 'ready';
  #trouble = '';
  #memoryPercent: number | null = null;
  #pending: Pending[] = [];
  #isClosed = false;
  #isStopping = false;
  /** Nothing is said before its answers can be heard. */
  readonly #isListening: Promise<void>;
  #heard: () => void = () => {};
  /** What you allowed for as long as this chat is open. */
  #allowed: ReadonlySet<string> = new Set();
  /** The price of each answer, because the same one is told several times. */
  readonly #costs = new Map<string, number>();
  #costBefore = 0;
  readonly #roles = new Map<string, string>();
  /** Questions that are answered, also when their card was not up yet. */
  readonly #answered = new Set<string>();
  /** Counts up when everything that was asked is off the table. */
  #round = 0;
  readonly #inputs = new Map<string, { tool: string; input: Json }>();
  readonly #writing = new Map<string, RedactedStream>();

  private constructor(plan: RunPlan, link: Link, model: Model, room: number, onEnd: () => void) {
    this.plan = plan;
    this.#link = link;
    this.#model = model;
    this.#room = room;
    this.#onEnd = onEnd;
    this.#isListening = new Promise((resolve) => { this.#heard = resolve; });
    void this.#listen();
  }

  /** Says nothing to anyone yet. Fails when the rules could not be set, because then nothing here is safe. */
  static async open(plan: Omit<RunPlan, 'id'> & { model: string }, start: Launch, onEnd: (run: OpenRun) => void): Promise<OpenRun> {
    const link = await start({ cwd: plan.cwd, mode: plan.mode, model: plan.model });
    try {
      const [providerID, modelID] = [plan.model.slice(0, plan.model.indexOf('/')), plan.model.slice(plan.model.indexOf('/') + 1)];
      const model = companiesIn(await link.call('GET', '/config/providers')).find((c) => c.id === providerID)?.models.find((m) => m.id === plan.model);
      if (!model) throw new NoSuchModel(plan.mode === 'look' ? 'OpenCode cannot use this model with “Only look”, because your own OpenCode settings are left out then. Choose another model, or “Ask me first”.' : 'OpenCode does not offer this model any more. Choose another one.');
      const permission = rulesFor(plan.mode);
      const session = plan.resume
        ? await link.call('PATCH', `/session/${plan.resume.id}`, { permission })
        : await link.call('POST', '/session', { title: plan.title, permission, model: { providerID, id: modelID } });
      const id = isObject(session) ? str(session.id) : '';
      if (!/^ses_\w{10,60}$/.test(id) || (plan.resume && id !== plan.resume.id) || !isObject(session) || !isSame(session.permission, permission)) throw new Error('This OpenCode did not take over the rules for this chat.');
      const run: OpenRun = new OpenRun({ ...plan, id }, link, { providerID, modelID }, model.room, () => onEnd(run));
      return run;
    } catch (error) { link.close(); throw error; }
  }

  async refusal(): Promise<string | null> { return this.#isClosed ? this.#trouble || 'The chat was closed before it began.' : null; }
  get status(): ChatStatus { return this.#pending.length ? 'asking' : this.#status; }
  get isBusy(): boolean { return this.status === 'working' || this.status === 'asking'; }
  get isClosed(): boolean { return this.#isClosed; }
  get #costUsd(): number { return [...this.#costs.values()].reduce((a, b) => a + b, 0); }
  show(): Shown { return { status: this.status, mode: this.plan.mode, lines: this.#lines, ask: this.#pending[0]?.ask ?? null, helpers: [], leftRunning: 0, costUsd: this.#costUsd, memoryPercent: this.#memoryPercent, trouble: this.#trouble }; }

  #changed(): void { this.version++; this.lastUsed = Date.now(); }
  #add(line: ChatLine): void { this.#lines = [...this.#lines, line].slice(-MOST_LINES); }
  #did(what: string): void { this.#lines = addDid(this.#lines, what, randomUUID(), Date.now()).slice(-MOST_LINES); }
  #fail(why: string): void { this.#status = 'failed'; this.#trouble = why; this.#changed(); }

  say(text: string): void {
    this.#add({ id: randomUUID(), who: 'you', text: said(text), at: Date.now() });
    this.#status = 'working';
    this.#trouble = '';
    this.#isStopping = false;
    this.#costBefore = this.#costUsd;
    this.#changed();
    this.#isListening.then(async () => { if (!this.#isClosed && !this.#isStopping) await this.#link.call('POST', `/session/${this.plan.id}/prompt_async`, { model: this.#model, system: HINTS, parts: [{ type: 'text', text }] }); }).catch((error: unknown) => {
      if (this.#isClosed) return;
      console.error('[opencode]', error);
      this.#fail('OpenCode did not take the message. The details are in the terminal.');
      this.close();
    });
  }

  async #listen(): Promise<void> {
    try {
      await this.#link.events((type, about) => { if (!this.#isClosed) this.#hear(type, about); });
      if (this.#isClosed) return;
    } catch (error) {
      if (this.#isClosed) return;
      console.error('[opencode]', error);
    }
    if (this.isBusy) this.#fail('OpenCode stopped before it was done. Say something to go on.');
    this.close();
  }

  #hear(type: string, about: Json): void {
    if (type === 'server.connected') this.#heard();
    if (about.sessionID !== this.plan.id) return;
    switch (type) {
      case 'message.updated': return this.#weigh(isObject(about.info) ? about.info : {});
      case 'message.part.updated': return this.#part(isObject(about.part) ? about.part : {});
      case 'message.part.delta': return this.#more(str(about.partID), str(about.field), str(about.delta));
      case 'permission.asked': void this.#mayI(about); return;
      case 'question.asked': return this.#question(about);
      case 'permission.replied': case 'question.replied': case 'question.rejected': return this.#settled(str(about.requestID));
      case 'session.status': return this.#state(isObject(about.status) ? about.status : {});
      case 'session.idle': return this.#rest();
      case 'session.error': return this.#wrong(isObject(about.error) ? about.error : {});
    }
  }

  #weigh(info: Json): void {
    this.#roles.set(str(info.id), str(info.role));
    if (info.role !== 'assistant') return;
    this.#costs.set(str(info.id), num(info.cost));
    const tokens = isObject(info.tokens) ? info.tokens : {};
    const cache = isObject(tokens.cache) ? tokens.cache : {};
    const used = num(tokens.input) + num(tokens.output) + num(tokens.reasoning) + num(cache.read) + num(cache.write);
    if (used && this.#room) this.#memoryPercent = Math.round((used / this.#room) * 100);
    this.#changed();
    const limit = this.plan.stopAtUsd ?? MOST_PER_MESSAGE_USD;
    if (this.#costUsd - this.#costBefore < limit || this.#isStopping) return;
    void this.#halt().then(() => { this.#fail(`It stopped at the limit for one message, $${limit.toFixed(2)}. Say something to go on.`); this.close(); });
  }

  #part(part: Json): void {
    const [id, type] = [str(part.id), str(part.type)];
    if (this.#roles.get(str(part.messageID)) !== 'assistant') return;
    if (type === 'tool') {
      const state = isObject(part.state) ? part.state : {};
      const call = keyOf(part.messageID, part.callID);
      if (state.status !== 'pending' && !this.#inputs.has(call)) this.#did(activityName(toolWord(str(part.tool))));
      if (state.status === 'pending') return;
      this.#inputs.set(call, { tool: str(part.tool), input: isObject(state.input) ? state.input : {} });
      return this.#changed();
    }
    if (type !== 'text' || part.synthetic === true) return;
    const isDone = isObject(part.time) && num(part.time.end) > 0;
    if (!isDone) { if (!this.#writing.has(id)) this.#writing.set(id, new RedactedStream(hideSecrets)); return; }
    this.#writing.delete(id);
    this.#write(id, said(str(part.text)));
  }

  #more(id: string, field: string, delta: string): void {
    const stream = this.#writing.get(id);
    if (!stream || field !== 'text') return;
    const more = stream.push(delta);
    const before = this.#lines.find((l) => l.id === id)?.text ?? '';
    if (more && before.length <= LONGEST_LINE) this.#write(id, before + more);
  }

  /** Words as they come in. The finished text takes their place. */
  #write(id: string, text: string): void {
    this.#trouble = '';
    if (this.#lines.some((l) => l.id === id)) this.#lines = this.#lines.map((l) => (l.id === id ? { ...l, text } : l)).filter((l) => l.text);
    else if (text) this.#add({ id, who: 'them', text, at: Date.now() });
    this.#changed();
  }

  async #mayI(about: Json): Promise<void> {
    const [id, permission] = [str(about.id), str(about.permission)];
    if (!/^\w{1,100}$/.test(id)) return;
    const patterns = Array.isArray(about.patterns) ? about.patterns.map(str) : [];
    const always = Array.isArray(about.always) ? about.always.map(str).filter(Boolean) : [];
    const call = isObject(about.tool) ? about.tool : {};
    const round = this.#round;
    const known = this.#inputs.get(keyOf(call.messageID, call.callID)) ?? await this.#lookUp(str(call.messageID), str(call.callID));
    if (this.#isClosed || this.#isStopping || round !== this.#round || this.#answered.has(id)) return;
    const meta = isObject(about.metadata) ? about.metadata : {};
    const command = str(known?.input.command) || str(meta.command);
    const { cwd, mode } = this.plan;
    const isFree = known !== undefined && (permission === 'edit' ? !patterns.some(isTender) && isFreeEdit(cwd, known.tool, known.input) : permission === 'grep' && isFreeSearch(cwd, known.input));
    if (isFree && (permission === 'grep' || mode === 'edit')) return this.#reply(id, 'once');
    const mayRepeat = always.length > 0 && !EVERY_TIME.includes(permission) && !patterns.some(isTender) && (permission !== 'edit' || isFree);
    if (mayRepeat && always.every((p) => this.#allowed.has(`${permission}: ${p}`))) return this.#reply(id, 'once');
    // Said by OpenCode itself, whatever the tool says about its own doing.
    const about1 = undisguised(patterns.length ? `${permission}: ${patterns.join('\n')}` : permission);
    const does = known ? detailOf(known.tool === PATCH ? PATCH : toolWord(known.tool), sameNames(known.input)) : undisguised(JSON.stringify(meta, null, 2));
    const detail = permission === 'bash' && known ? does : `${about1}\n\n${does}`;
    if (detail.length > LONGEST_DETAIL) { this.#did('Refused something too long to show you'); return this.#reply(id, 'reject', 'This is too long for the owner to read before deciding. Do it in smaller steps.'); }
    const rules = undisguised(always.map((p) => `${permission}: ${p}`).join('\n'));
    this.#wait({
      ask: { id, kind: 'permission', title: WANTS[permission] ?? `It wants to use “${undisguised(permission).slice(0, 80)}”`, detail, always: mayRepeat && rules.length <= LONGEST_RULES ? rules : null, questions: [] },
      permission, always, questions: [], command,
    });
  }

  /** The question came before the news of what it is about. */
  async #lookUp(messageId: string, callId: string): Promise<{ tool: string; input: Json } | undefined> {
    if (!/^\w{1,100}$/.test(messageId)) return undefined;
    try {
      const message = await this.#link.call('GET', `/session/${this.plan.id}/message/${messageId}`);
      const part = list(isObject(message) ? message.parts : null).find((p) => p.callID === callId);
      return part && isObject(part.state) && isObject(part.state.input) ? { tool: str(part.tool), input: part.state.input } : undefined;
    } catch (error) { console.error('[opencode]', error); return undefined; }
  }

  #question(about: Json): void {
    const questions = list(about.questions);
    this.#wait({
      ask: {
        id: str(about.id), kind: 'questions', title: 'A question for you', detail: '', always: null,
        questions: questions.map((q) => ({ question: shownText(q.question), header: clean(q.header, 40), many: q.multiple === true, options: list(q.options).map((o) => ({ label: shownText(o.label), about: clean(o.description, 300) })) })),
      },
      permission: 'question', always: [], questions,
    });
  }

  #wait(pending: Pending): void {
    if (this.#pending.some((p) => p.ask.id === pending.ask.id)) return;
    this.#pending = [...this.#pending, pending];
    this.#changed();
  }
  #settled(id: string): void { this.#answered.add(id); this.#pending = this.#pending.filter((p) => p.ask.id !== id); this.#changed(); }

  #reply(id: string, reply: 'once' | 'reject', message?: string): void { this.#send(`/permission/${id}/reply`, { reply, ...(message ? { message } : {}) }); }
  #send(path: string, body: unknown): void {
    this.#link.call('POST', path, body).catch((error: unknown) => {
      if (this.#isClosed) return;
      console.error('[opencode]', error);
      this.#fail('Your answer did not reach OpenCode, so the chat was closed. Say something to go on.');
      this.close();
    });
  }

  answer(askId: string, { how, answers = {} }: Reply): boolean {
    const pending = this.#pending.find((p) => p.ask.id === askId);
    if (!pending || !/^\w{1,100}$/.test(askId)) return false;
    const { ask, permission, always, questions, command } = pending;
    if (ask.kind === 'questions') {
      if (how === 'no') this.#send(`/question/${askId}/reject`, {});
      else {
        const given = questions.map((q) => {
          const answer = Object.hasOwn(answers, shownText(q.question)) ? answers[shownText(q.question)]! : '';
          return [list(q.options).map((o) => str(o.label)).filter((label) => shownText(label) !== label).reduce((text, label) => text.split(shownText(label)).join(label), answer)];
        });
        this.#send(`/question/${askId}/reply`, { answers: given });
        this.#add({ id: randomUUID(), who: 'you', text: said(Object.values(answers).join('\n')), at: Date.now() });
      }
    } else if (how === 'no') this.#reply(askId, 'reject', 'The owner said no. Do not try the same thing another way. Ask what they would like instead.');
    else {
      // Kept here and not in OpenCode, which would keep it for longer than this chat.
      if (how === 'always' && ask.always !== null) this.#allowed = new Set([...this.#allowed, ...always.map((p) => `${permission}: ${p}`)]);
      if (permission === 'bash' && command) this.#link.allow(command);
      this.#reply(askId, 'once');
    }
    this.#settled(askId);
    return true;
  }

  #state(status: Json): void {
    if (status.type === 'retry') this.#trouble = `The company behind this model is hard to reach. Trying again. ${hideSecrets(clean(status.message, 200))}`.trim();
    if (status.type === 'busy' && !this.#isStopping) this.#status = 'working';
    this.#changed();
  }
  /** Nothing that was asked or allowed counts any longer. */
  #clear(): void { this.#round++; this.#pending = []; this.#link.forget(); }
  #rest(): void { this.#writing.clear(); this.#clear(); if (this.#status !== 'failed') this.#status = 'ready'; this.#changed(); }
  #wrong(error: Json): void {
    if (error.name === 'MessageAbortedError' || this.#isStopping) return;
    const why = hideSecrets(clean(isObject(error.data) ? error.data.message : '', 300)) || clean(error.name, 60) || 'no reason was given';
    console.error('[opencode]', clean(error.name, 60), why);
    this.#trouble = `OpenCode could not finish: ${why}`;
    this.#changed();
  }

  async #halt(): Promise<void> {
    this.#isStopping = true;
    this.#clear();
    try { await this.#link.call('POST', `/session/${this.plan.id}/abort`); } catch (error) { console.error('[opencode] Could not stop it gently, so it was closed.', error); this.close(); }
  }
  async stop(): Promise<void> {
    if (!this.isBusy) return;
    this.#did('Stopped by you');
    this.#status = 'ready';
    this.#changed();
    await this.#halt();
  }

  close(): void {
    if (this.#isClosed) return;
    this.#isClosed = true;
    this.#pending = [];
    this.#link.close();
    this.#changed();
    this.#onEnd();
  }
}
/** Something the person can solve by choosing another model. */
export class NoSuchModel extends Error {}
