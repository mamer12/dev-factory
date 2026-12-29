/** Your conversations with Claude Code and OpenCode, per project: read, go on, start, sort. */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { goalText, type TeamJob } from '../shared/goal.ts';
import type { ChatInfo, ChatLine, ChatMode, ChatRun as Shown, Company, OpenBox, Toolbox, Waiting } from '../shared/types.ts';
import type { ChatTool } from '../shared/tools.ts';
import { clean, modelName, READ_FIRST } from '../shared/text.ts';
import type { AgentSource, SessionRecord } from './adapter/types.ts';
import { ChatRun, type Reply, type RunPlan, type Runner } from './chat-run.ts';
import { askCompanies, findOpenCode, type Launch, launch, ownSettings, startsAnyway } from './open-code.ts';
import { NoSuchModel, OpenRun } from './open-run.ts';
import { type RunQuery, whyNot } from './followup.ts';
import { whyNotHere } from './claude-env.ts';
import { SpaceFile } from './keep.ts';
import type { Move } from './moves.ts';
import { entry } from './labels.ts';
import { foldRepeats, type Office } from './office.ts';
import { askToolbox } from './toolbox.ts';

export const MAX_MESSAGE = 12_000;
export const LONGEST_TITLE = 80;
/** Documents that can go with one message. */
export const MOST_HANDED = 10;
const DAY = 24 * 3_600_000;
const SHOW_DAYS = 180;
const MOST_CHATS = 200;
const MOST_OPEN = 3;
const IDLE_CLOSE_MS = 10 * 60_000;
/** Something it started may still be running, such as a long build. */
const LEFT_RUNNING_CLOSE_MS = 60 * 60_000;
const KEEP_FAILED_MS = 24 * 60 * 60_000;
const MOST_FAILED = 20;
/** Less than this part of a limit is not worth starting with. */
const WORTH_STARTING = 0.02;
const LOOK_FOR_IDLE_MS = 30_000;
/** The last lines of a chat reach its file a little after it ended. */
const SETTLES_MS = 15_000;
const TOOLBOX_KEPT_MS = 10 * 60_000;

const Note = z.strictObject({ title: z.string().max(LONGEST_TITLE).optional(), pinned: z.boolean().optional(), away: z.boolean().optional(), agent: z.string().max(120).optional(), /** Documents it was handed. */ papers: z.array(z.string().max(60)).max(MOST_HANDED * 5).optional(), /** The most it may use, and what it used of that. */ limitUsd: z.number().positive().optional(), spentUsd: z.number().nonnegative().optional(), /** What the whole chat had cost when it last closed. */ totalUsd: z.number().nonnegative().optional() });
const Notes = z.strictObject({ schemaVersion: z.literal(1), chats: z.record(z.string().max(100), Note) });
export type ChatNote = Pick<z.infer<typeof Note>, 'title' | 'pinned' | 'away'>;

/** The documents are named in the message itself, so you see exactly what was handed over. */
const withPapers = (text: string, handed: readonly { name: string; path: string }[]): string => (handed.length ? `${text}\n\n${READ_FIRST}\n${handed.map((p) => `- ${p.name}: ${p.path}`).join('\n')}` : text);

/** Something the person can understand and do something about. */
export class ChatTrouble extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export interface NewChat { /** Documents to hand over. */ papers?: readonly string[]; projectId: string; folderId: string; isTrusted: boolean; text: string; mode: ChatMode; model: string | null; agent: string | null; /** Otherwise the first words. */ title?: string; stopAtUsd?: number; /** The one who answers leads others. */ team?: TeamJob; /** Nobody is watching, so a refusal has to be told to whoever started it. */ isAlone?: boolean }
interface Open { run: Runner; tool: ChatTool; company?: string; space: string; projectId: string; cwd: string; title: string; model: string; /** What was said before this app took over. */ base: ChatLine[]; isCut: boolean }
export interface Seen { info: ChatInfo; base: ChatLine[]; isCut: boolean; run: Shown | null; /** Changes whenever there is something new. */ version: string; baseVersion: string }
type Hand = (space: string, projectId: string, ids: readonly string[]) => { name: string; folder: string; path: string }[];
interface Parts { office: Pick<Office, 'conversations' | 'foldersOf' | 'placeOf' | 'snapshot'>; source: Pick<AgentSource, 'projects' | 'talk'>; start?: RunQuery; /** Starts OpenCode. */ launch?: Launch; env?: NodeJS.ProcessEnv; folder?: string; /** Finds the documents of a project. */ hand?: Hand }

/** Settings can start programs before anyone is asked. */
const whyClosed = (cwd: string): string | null => {
  const settings = ownSettings(cwd);
  return settings && `This project has OpenCode settings of its own (${clean(basename(settings), 40)}). They can start programs before you are asked, so open it in OpenCode itself.`;
};
const chatTool = (session: SessionRecord): ChatTool => (session.tool === 'opencode' ? 'opencode' : 'claude-code');
const idOf = (path: string): string => createHash('sha256').update(path).digest('hex').slice(0, 12);

export class ChatDesk {
  readonly #office: Parts['office'];
  readonly #source: Parts['source'];
  readonly #start: RunQuery;
  readonly #launch: Launch;
  #companies: { at: number; found: Promise<Company[]> } | null = null;
  /** Chats that are starting and hold a place already. */
  #arriving = 0;
  readonly #env: NodeJS.ProcessEnv;
  readonly #hand: Hand;
  readonly #notes: SpaceFile<z.infer<typeof Notes>>;
  readonly #open = new Map<string, Open>();
  /** When a chat was last at work here, because its last words reach the records a little later. */
  readonly #left = new Map<string, number>();
  /** Which company you said may read which chat, for as long as this app is open. */
  readonly #fine = new Map<string, string>();
  /** Chats that are being opened this moment, so a double click cannot open one twice. */
  readonly #opening = new Set<string>();
  readonly #toolboxes = new Map<string, { at: number; box: Promise<Omit<Toolbox, 'folders'>> }>();
  readonly #timer: NodeJS.Timeout;

  constructor({ office, source, start = query, launch: open = launch, env = process.env, folder, hand = () => [] }: Parts) {
    this.#hand = hand;
    this.#office = office;
    this.#source = source;
    this.#start = start;
    this.#launch = open;
    this.#env = env;
    this.#notes = new SpaceFile('chats', Notes, { schemaVersion: 1, chats: {} }, folder);
    this.#timer = setInterval(() => this.#closeIdle(), LOOK_FOR_IDLE_MS).unref();
  }

  /** What a chat of this app needs from the person: an answer, or a look because it stopped before it was done. */
  needs(id: string, lastActiveAt = 0): 'answer' | 'look' | null {
    const run = this.#open.get(id)?.run;
    if (run?.status === 'asking') return 'answer';
    if (run?.status !== 'failed') return null;
    if (!run.isClosed || lastActiveAt <= run.lastUsed + SETTLES_MS) return 'look';
    this.#open.delete(id); // it went on somewhere else since then, so why it stopped here is old news
    return null;
  }
  isBusy(id: string): boolean { return this.#open.get(id)?.run.isBusy ?? false; }

  #note(space: string, ids: readonly string[]): z.infer<typeof Note> {
    const { chats } = this.#notes.read(space);
    return ids.map((id) => entry(chats, id)).find(Boolean) ?? {};
  }

  #infoOf(space: string, projectId: string, session: SessionRecord, ids: readonly string[]): ChatInfo {
    const note = this.#note(space, ids);
    const open = this.#open.get(session.id);
    const elsewhere = this.#isElsewhere(session);
    return {
      tool: chatTool(session), ...(session.company ? { company: clean(session.company, 60) } : {}), ...(this.#needsYes(session) ? { needsYes: true } : {}),
      id: session.id, projectId, title: note.title || open?.title || clean(session.title, LONGEST_TITLE) || 'A chat without a name', model: modelName(session.model), lastActiveAt: Math.max(session.lastActiveAt, open?.run.lastUsed ?? 0),
      pinned: note.pinned ?? false, away: note.away ?? false, elsewhere, status: open && !open.run.isClosed ? open.run.status : elsewhere ? 'elsewhere' : null, repeats: ids.length,
    };
  }

  #needsYes = ({ id, tool, company }: SessionRecord): boolean => tool === 'opencode' && this.#fine.get(id) !== company;

  /** OpenCode does not say who holds a chat, only whether something is going on in it. */
  #isElsewhere(session: SessionRecord): boolean {
    if (!session.tool) return session.elsewhere;
    const open = this.#open.get(session.id);
    // Its last words may still be on their way into the records after it was closed here.
    if (open && (!open.run.isClosed || session.lastActiveAt <= open.run.lastUsed + SETTLES_MS)) return false;
    if (session.lastActiveAt <= (this.#left.get(session.id) ?? 0) + SETTLES_MS) return false;
    return session.live === 'busy' || session.needsAnswer;
  }

  /** A chat that was started a moment ago has no file of its own yet. */
  #infoOfOpen(id: string, { space, projectId, title, model, run, tool, company }: Open): ChatInfo {
    const note = this.#note(space, [id]);
    return { id, projectId, tool, ...(company ? { company } : {}), title: note.title || title, model: modelName(model), lastActiveAt: run.lastUsed, pinned: note.pinned ?? false, away: note.away ?? false, elsewhere: false, status: run.isClosed ? null : run.status, repeats: 1 };
  }

  /** Every chat of this space that waits for you or stopped too early, oldest first. Only looks at what is in memory. */
  waiting(space: string): Waiting[] {
    return [...this.#open].filter(([, o]) => o.space === space).flatMap(([id, { projectId, title, run }]): Waiting[] => {
      const about = { id, projectId, title: this.#note(space, [id]).title || title };
      if (run.status === 'failed') return [{ ...about, askId: `stopped.${run.startedAt}`, kind: 'stopped' }];
      const ask = run.isClosed ? null : run.show().ask;
      return ask ? [{ ...about, askId: ask.id, kind: ask.kind }] : [];
    });
  }

  /** You have seen that it stopped. The chat itself stays where it is. */
  noted(space: string, id: string): void {
    const open = this.#open.get(id);
    if (open?.space !== space || open.run.status !== 'failed') return; // someone was faster
    open.run.close();
    this.#open.delete(id);
  }

  async list(space: string, projectId: string): Promise<ChatInfo[]> {
    const here = (await this.#office.conversations(space, Date.now() - SHOW_DAYS * DAY)).filter((c) => c.projectId === projectId).map((c) => c.session);
    const known = foldRepeats(here).map(({ session, ids }) => this.#infoOf(space, projectId, session, ids));
    const ids = new Set(here.map((s) => s.id));
    const fresh = [...this.#open].filter(([id, o]) => o.space === space && o.projectId === projectId && !ids.has(id)).map(([id, o]) => this.#infoOfOpen(id, o));
    return [...fresh, ...known].toSorted((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastActiveAt - a.lastActiveAt).slice(0, MOST_CHATS);
  }

  /** A chat is only ever found through the space it belongs to. */
  async #find(space: string, id: string): Promise<{ projectId: string; session: SessionRecord } | null> {
    return (await this.#office.conversations(space, 0)).find((c) => c.session.id === id) ?? null;
  }

  async see(space: string, id: string): Promise<Seen> {
    const open = this.#open.get(id);
    const found = await this.#find(space, id);
    // The reason why it stopped is old news once the chat went on somewhere else.
    if (open?.run.isClosed && found && found.session.lastActiveAt > open.run.lastUsed + SETTLES_MS) { this.#open.delete(id); return this.see(space, id); }
    if (open?.space === space) {
      const info = found ? this.#infoOf(space, found.projectId, found.session, [id]) : this.#infoOfOpen(id, open);
      return { info, base: open.base, isCut: open.isCut, run: open.run.show(), version: `${open.run.plan.id}.${open.run.version}.${JSON.stringify(info)}`, baseVersion: `open.${open.run.startedAt}` };
    }
    if (!found) throw new ChatTrouble(404, 'This chat is not here any more.');
    const talk = await this.#source.talk(id);
    if (!talk) throw new ChatTrouble(404, 'This chat could not be read. Its file may have been removed.');
    const info = this.#infoOf(space, found.projectId, found.session, [id]);
    return { info, base: talk.lines, isCut: talk.isCut, run: null, version: `file.${talk.version}.${JSON.stringify(info)}`, baseVersion: `file.${talk.version}` };
  }

  /** Something may have changed since. Cheap enough to ask many times a second. */
  pulse(id: string): string { const open = this.#open.get(id); return open ? `${open.run.startedAt}.${open.run.version}` : ''; }

  async #folders(space: string, projectId: string, tool: ChatTool = 'claude-code'): Promise<{ path: string; id: string; name: string; isKnown: boolean }[]> {
    // A space nobody has looked at since the start is not known yet.
    if (!this.#office.foldersOf(space, projectId)) await this.#office.snapshot(space);
    const scanned = this.#office.foldersOf(space, projectId);
    if (!scanned) throw new ChatTrouble(404, 'No such project here.');
    const used = new Set((await this.#source.projects()).map((p) => p.cwd));
    const talkedIn = (await this.#office.conversations(space, 0)).filter((c) => c.projectId === projectId && (tool === 'opencode' || !c.session.tool)).toSorted((a, b) => b.session.lastActiveAt - a.session.lastActiveAt).map((c) => c.session.cwd);
    return [...new Set([...talkedIn, ...scanned.map((f) => f.path)])].filter((path) => existsSync(path)).map((path) => ({ path, id: idOf(path), name: clean(basename(path), 60), isKnown: used.has(path) }));
  }

  async toolbox(space: string, projectId: string, folderId: string | null): Promise<Toolbox> {
    const refusal = whyNot(this.#env);
    if (refusal) throw new ChatTrouble(400, refusal);
    const folders = await this.#folders(space, projectId);
    const folder = folders.find((f) => f.id === folderId) ?? folders[0];
    if (!folder) throw new ChatTrouble(404, 'This project has no folder on this computer any more.');
    const key = `${folder.path}.${folder.isKnown}`;
    const kept = this.#toolboxes.get(key);
    const box = kept && Date.now() - kept.at < TOOLBOX_KEPT_MS ? kept.box : askToolbox(this.#start, folder.path, folder.isKnown);
    if (box !== kept?.box) this.#toolboxes.set(key, { at: Date.now(), box });
    try {
      return { folders: folders.map(({ id, name, isKnown }) => ({ id, name, isKnown })), ...(await box) };
    } catch (error) {
      this.#toolboxes.delete(key);
      console.error('[chat]', error);
      throw new ChatTrouble(502, 'Claude Code did not answer. Check that it is installed and signed in.');
    }
  }

  /** Where a chat through OpenCode can work, and everyone who can answer. */
  async openBox(space: string, projectId: string): Promise<OpenBox> {
    const folders = (await this.#folders(space, projectId, 'opencode')).map(({ id, name, path }) => ({ id, name, closed: whyClosed(path) }));
    return { folders, companies: await this.#askCompanies() };
  }

  async #askCompanies(): Promise<Company[]> {
    if (!findOpenCode(this.#env) && this.#launch === launch) throw new ChatTrouble(404, 'OpenCode was not found on this computer.');
    const kept = this.#companies;
    const now = kept && Date.now() - kept.at < TOOLBOX_KEPT_MS ? kept : { at: Date.now(), found: askCompanies(this.#launch) };
    this.#companies = now;
    try { return await now.found; } catch (error) {
      this.#companies = null;
      console.error('[opencode]', error);
      throw new ChatTrouble(502, 'OpenCode did not answer. Open it once in a terminal to see whether it works.');
    }
  }

  /** The folder a new helper would live in. */
  async folder(space: string, projectId: string, folderId: string, tool?: ChatTool): Promise<string> {
    const folder = (await this.#folders(space, projectId, tool)).find((f) => f.id === folderId);
    if (!folder) throw new ChatTrouble(404, 'That folder is not part of this project.');
    return folder.path;
  }
  /** The main folder of a project, so that a new project can stand next to it. */
  async home(space: string, projectId: string): Promise<string | null> {
    const known = await this.#folders(space, projectId);
    // Folders found by looking come first. An agent may only have worked in a folder deep inside.
    const found = this.#office.foldersOf(space, projectId)?.[0]?.path;
    let top = found ?? known.map((f) => f.path).toSorted((a, b) => a.length - b.length)[0];
    if (found || !top) return top ?? null;
    for (let up = dirname(top); up !== top; up = dirname(top)) {
      const place = await this.#office.placeOf(up);
      if (place?.space !== space || place.projectId !== projectId) break;
      top = up;
    }
    return top;
  }
  forgetToolboxes(): void { this.#toolboxes.clear(); }

  async begin(space: string, { projectId, folderId, isTrusted, text, mode, model, agent, title: given, isAlone, team, stopAtUsd = team?.stopAtUsd, papers = [] }: NewChat): Promise<string> {
    if (team && (mode === 'look' || agent)) throw new ChatTrouble(400, 'A team job needs a lead who may hand out work. Choose “Ask me first” or “May edit files”.');
    const folder = (await this.#folders(space, projectId)).find((f) => f.id === folderId);
    if (!folder) throw new ChatTrouble(404, 'That folder is not part of this project.');
    // Claude Code asks this too before it works in a folder for the first time.
    if (!folder.isKnown && !isTrusted) throw new ChatTrouble(409, 'Claude has never worked in this folder. Say that you trust it first.');
    const handed = this.#hand(space, projectId, papers);
    const id = randomUUID();
    const title = given ?? (clean(text.split('\n')[0], 60) || 'New chat');
    const run = this.#run({ id, cwd: folder.path, mode, title, model, agent, resume: null, papers: handed.map((p) => p.folder), ...(stopAtUsd ? { stopAtUsd } : {}) }, { space, projectId, cwd: folder.path, title, model: model ?? '', base: [], isCut: false });
    if (stopAtUsd) this.#annotate(space, id, { limitUsd: stopAtUsd });
    run.say(withPapers(team ? goalText(text, team.members) : text, handed));
    const refusal = isAlone ? await run.refusal() : null;
    if (refusal) { this.#open.delete(id); throw new ChatTrouble(400, refusal); }
    // The one who does it keeps their own rules and limits when the chat goes on later.
    if (agent || papers.length) this.#annotate(space, id, { ...(agent && { agent }), ...(papers.length && { papers: [...papers] }) });
    return id;
  }

  /** The folders of documents it was handed earlier. One that was taken away since is no reason to stop. */
  #stillThere(space: string, projectId: string, ids: readonly string[]): string[] {
    return ids.flatMap((id) => { try { return this.#hand(space, projectId, [id]).map((p) => p.folder); } catch { return []; } });
  }

  /** Goes on with a chat. One that is open in another program is left alone, and you go on in a copy. */
  async say(space: string, id: string, { text, mode, model, papers = [], isFine = false }: { text: string; mode: ChatMode; model: string | null; papers?: readonly string[]; /** Its company may read it. Only asked for chats of OpenCode. */ isFine?: boolean }): Promise<{ id: string; isCopy: boolean }> {
    if (this.#opening.has(id)) throw new ChatTrouble(409, 'This chat is just opening. Try again in a moment.');
    this.#opening.add(id);
    try {
      const open = this.#open.get(id);
      if (open && open.space !== space) throw new ChatTrouble(404, 'This chat is not here any more.');
      const found = await this.#find(space, id);
      const isOpenCode = (open?.tool ?? (found ? chatTool(found.session) : null)) === 'opencode';
      if (isOpenCode && (papers.length || model !== null)) throw new ChatTrouble(400, 'A chat in OpenCode keeps its model, and documents cannot be handed to it yet.');
      const project = open?.projectId ?? found?.projectId;
      const handed = project ? this.#hand(space, project, papers) : [];
      const message = withPapers(text, handed);
      if (open && !open.run.isClosed) {
        const isShared = found ? this.#isElsewhere(found.session) : false;
        if (!isShared && open.run.plan.mode === mode && (model === null || open.run.plan.model === model) && handed.every((p) => open.run.plan.papers?.includes(p.folder))) { open.run.say(message); return { id, isCopy: false }; }
        if (open.run.isBusy) throw new ChatTrouble(409, isShared ? 'It is still working, and it is open in another program too. Wait until it is done, or stop it first.' : 'It is still working. Change that when it is done, or stop it first.');
        open.run.close();
        this.#open.delete(id);
      }
      if (!found) throw new ChatTrouble(404, 'This chat is not here any more.');
      const { session, projectId } = found;
      if (!existsSync(session.cwd)) throw new ChatTrouble(410, 'The folder of this chat is gone, so it cannot go on.');
      if (isOpenCode) { await this.#sayOpen(space, found, message, mode, isFine); return { id, isCopy: false }; }
      const talk = await this.#source.talk(id);
      const isCopy = session.elsewhere;
      const { agent = null, papers: before = [], limitUsd, spentUsd = 0, totalUsd = 0 } = this.#note(space, [id]);
      // What is left of the limit. Once that is used up, writing again is your yes to the same amount once more.
      const left = limitUsd ? limitUsd - spentUsd : 0;
      const isUsedUp = limitUsd !== undefined && left < limitUsd * WORTH_STARTING;
      const known = [...new Set([...before, ...papers])].slice(-MOST_HANDED * 5);
      const newId = isCopy ? randomUUID() : id;
      const was = this.#infoOf(space, projectId, session, [id]).title;
      const title = isCopy ? `${was.slice(0, LONGEST_TITLE - 7)} (copy)` : was;
      this.#run(
        { id: newId, cwd: session.cwd, mode, title, model, agent, resume: { id, asCopy: isCopy }, papers: this.#stillThere(space, projectId, known), ...(limitUsd ? { stopAtUsd: isUsedUp ? limitUsd : left } : {}) },
        { space, projectId, cwd: session.cwd, title, model: model ?? session.model, base: talk?.lines ?? [], isCut: talk?.isCut ?? false },
      ).say(message);
      if (limitUsd) this.#annotate(space, newId, { limitUsd, spentUsd: isUsedUp ? 0 : spentUsd, totalUsd });
      if ((agent && isCopy) || known.length) this.#annotate(space, newId, { ...(agent && { agent }), ...(known.length && { papers: known }) });
      return { id: newId, isCopy };
    } finally { this.#opening.delete(id); }
  }

  /** A new chat with a model of another company. Its words go to that company, so you have to say that this is fine. */
  async beginOpen(space: string, { projectId, folderId, text, mode, model, isFine }: { projectId: string; folderId: string; text: string; mode: ChatMode; model: string; isFine: boolean }): Promise<string> {
    const cwd = await this.folder(space, projectId, folderId, 'opencode');
    const company = model.slice(0, model.indexOf('/'));
    if (!isFine) throw new ChatTrouble(409, 'Say first that this company may read what this project holds.');
    const title = clean(text.split('\n')[0], 60) || 'New chat';
    const run = await this.#runOpen({ cwd, mode, title, model, agent: null, resume: null }, { tool: 'opencode', company, space, projectId, cwd, title, model: model.slice(company.length + 1), base: [], isCut: false });
    this.#fine.set(run.plan.id, company);
    run.say(text);
    return run.plan.id;
  }

  /** Goes on with a chat of OpenCode, with the model and the company it already has. */
  async #sayOpen(space: string, found: { projectId: string; session: SessionRecord }, text: string, mode: ChatMode, isFine: boolean): Promise<void> {
    const { projectId, session: { id, cwd, model, company, ...session } } = found;
    if (this.#isElsewhere(found.session)) throw new ChatTrouble(409, 'It is working in OpenCode right now. Wait until it is done, or stop it there.');
    if (!model || !company) throw new ChatTrouble(409, 'OpenCode did not write down which model this chat uses. Go on with it in OpenCode once.');
    if (this.#needsYes(found.session) && !isFine) throw new ChatTrouble(409, 'Say first that this company may read what this project holds.');
    const talk = await this.#source.talk(id);
    const title = this.#infoOf(space, projectId, { id, cwd, model, company, ...session }, [id]).title;
    const run = await this.#runOpen({ cwd, mode, title, model: `${company}/${model}`, agent: null, resume: { id, asCopy: false } }, { tool: 'opencode', company, space, projectId, cwd, title, model, base: talk?.lines ?? [], isCut: talk?.isCut ?? false });
    this.#fine.set(id, company);
    run.say(text);
  }

  async #runOpen(plan: Omit<RunPlan, 'id'> & { model: string }, about: Omit<Open, 'run'>): Promise<OpenRun> {
    const closed = whyClosed(plan.cwd) ?? (plan.mode === 'look' && startsAnyway() ? 'Your own OpenCode settings in ~/.opencode can start programs, so “Only look” cannot be promised. Choose “Ask me first”.' : null);
    if (closed) throw new ChatTrouble(400, closed);
    this.#makeRoom();
    this.#arriving++;
    try {
      const run = await OpenRun.open(plan, this.#launch, (r) => this.#ended(r.plan.id, r));
      this.#open.set(run.plan.id, { ...about, run });
      return run;
    } catch (error) {
      if (error instanceof NoSuchModel) throw new ChatTrouble(400, error.message);
      console.error('[opencode]', error);
      throw new ChatTrouble(502, 'OpenCode could not start this chat, so nothing was sent. The details are in the terminal.');
    } finally { this.#arriving--; }
  }

  #run(plan: RunPlan, about: Omit<Open, 'run' | 'tool'>): ChatRun {
    const refusal = whyNot(this.#env) ?? whyNotHere(plan.cwd);
    if (refusal) throw new ChatTrouble(400, refusal);
    this.#makeRoom();
    const run = new ChatRun(plan, this.#start, () => this.#ended(plan.id, run));
    this.#open.set(plan.id, { ...about, tool: 'claude-code', run });
    return run;
  }

  /** One that failed or was stopped stays, so you can read why. Any other goes back to being a file. */
  #ended(id: string, run: Runner): void {
    this.#left.set(id, Date.now());
    const open = this.#open.get(id);
    if (open?.run !== run) return;
    const { limitUsd, spentUsd = 0, totalUsd = 0 } = this.#note(open.space, [id]);
    if (limitUsd) {
      // A chat that goes on counts from where it was, unless Claude Code lost that number. Then it starts at nothing.
      const cost = run.show().costUsd;
      const more = cost >= totalUsd ? cost - totalUsd : cost;
      this.#annotate(open.space, id, { spentUsd: spentUsd + more, totalUsd: totalUsd + more });
    }
    if (run.show().status !== 'failed' && !run.wasStopped) this.#open.delete(id);
  }

  #makeRoom(): void {
    const running = [...this.#open.values()].map((o) => o.run).filter((r) => !r.isClosed);
    if (running.length + this.#arriving < MOST_OPEN) return;
    const idle = running.filter((r) => !r.isBusy).toSorted((a, b) => (a.leftRunning ?? 0) - (b.leftRunning ?? 0) || a.lastUsed - b.lastUsed)[0];
    if (!idle) throw new ChatTrouble(429, `${MOST_OPEN} chats are working right now. Wait for one of them, or stop one.`);
    idle.close();
  }

  #closeIdle(): void {
    for (const [id, { run }] of [...this.#open]) {
      const quiet = Date.now() - run.lastUsed;
      if (run.isBusy || quiet < (run.leftRunning ? LEFT_RUNNING_CLOSE_MS : IDLE_CLOSE_MS)) continue;
      run.close();
      // One that failed waits longer, so you find out why when you are back.
      if (run.status !== 'failed' || quiet > KEEP_FAILED_MS) this.#open.delete(id);
    }
    const failed = [...this.#open].filter(([, o]) => o.run.isClosed).toSorted(([, a], [, b]) => b.run.lastUsed - a.run.lastUsed);
    for (const [id] of failed.slice(MOST_FAILED)) this.#open.delete(id);
  }

  #running(space: string, id: string): Runner {
    const open = this.#open.get(id);
    if (!open || open.space !== space || open.run.isClosed) throw new ChatTrouble(404, 'This chat is not running any more.');
    return open.run;
  }

  answer(space: string, id: string, askId: string, reply: Reply): void {
    if (!this.#running(space, id).answer(askId, reply)) throw new ChatTrouble(409, 'That question is no longer open.');
  }

  async stop(space: string, id: string): Promise<void> { await this.#running(space, id).stop(); }

  /** Your own order: a name, a pin, or out of sight. Claude Code's own files stay as they are. */
  async keep(space: string, id: string, note: ChatNote): Promise<void> {
    if (this.#open.get(id)?.space !== space && !(await this.#find(space, id))) throw new ChatTrouble(404, 'This chat is not here any more.');
    this.#annotate(space, id, note);
  }

  #annotate(space: string, id: string, note: z.infer<typeof Note>): void {
    const { chats } = this.#notes.read(space);
    this.#notes.write(space, { schemaVersion: 1, chats: { ...chats, [id]: { ...entry(chats, id), ...note } } });
  }

  /** After projects moved: a chat whose project now belongs to another space, or is hidden, is closed here at once. */
  async rearrange(): Promise<void> {
    await Promise.all([...this.#open].map(async ([id, open]) => {
      const place = await this.#office.placeOf(open.cwd);
      if (this.#open.get(id) !== open) return;
      if (place?.space === open.space) { this.#open.set(id, { ...open, projectId: place.projectId }); return; }
      // Its note has moved already, and what it used belongs there.
      if (place) this.#open.set(id, { ...open, space: place.space, projectId: place.projectId });
      open.run.close();
      this.#open.delete(id);
    }));
  }

  /** Names, pins and handed documents go along when a project moves to another space. */
  async follow(moves: readonly Move[]): Promise<void> {
    for (const { from, to } of moves) {
      if (from.space === to.space) continue;
      const here = new Set((await this.#office.conversations(to.space, 0)).filter((c) => c.projectId === to.projectId).map((c) => c.session.id));
      const all = Object.entries(this.#notes.read(from.space).chats);
      const going = all.filter(([id]) => here.has(id));
      if (!going.length) continue;
      this.#notes.write(to.space, { schemaVersion: 1, chats: { ...this.#notes.read(to.space).chats, ...Object.fromEntries(going) } });
      this.#notes.write(from.space, { schemaVersion: 1, chats: Object.fromEntries(all.filter(([id]) => !here.has(id))) });
    }
  }

  closeAll(): void {
    clearInterval(this.#timer);
    for (const { run } of [...this.#open.values()]) run.close();
  }
}
