import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { LONGEST_AGENT, RIGHTS } from '../shared/agent-file.ts';
import { GOAL_LIMITS, MOST_MEMBERS } from '../shared/goal.ts';
import type { ChatView } from '../shared/types.ts';
import { hire } from './agents.ts';
import { type ChatDesk, ChatTrouble, LONGEST_TITLE, MAX_MESSAGE, MOST_HANDED } from './chats.ts';
import { headers, json, readBody } from './reply.ts';

const PULSE_MS = 200;
/** How often the file of a chat that runs somewhere else is looked at. */
const FILE_MS = 1500;
const HEARTBEAT_MS = 15_000;
const MOST_WATCHERS = 8;
const MAX_BODY = 96 * 1024;

const Space = z.string().max(40);
const Id = z.union([z.uuid(), z.string().regex(/^ses_\w{10,60}$/)]);
const Project = z.string().min(1).max(200);
const Folder = z.string().regex(/^[0-9a-f]{12}$/);
const Pick = z.string().regex(/^\w[\w:.[\]-]{0,119}$/).nullable();
const Mode = z.enum(['look', 'ask', 'edit']);
const Papers = z.array(z.uuid()).max(MOST_HANDED).optional();
/** A whole team on one goal always has a limit, because it works on its own for longer. */
const Team = z.strictObject({ members: z.array(Pick.unwrap()).max(MOST_MEMBERS), stopAtUsd: z.number().positive().max(Math.max(...GOAL_LIMITS)) }).optional();
const Text = z.string().trim().min(1).max(MAX_MESSAGE);

const Asked = {
  toolbox: z.strictObject({ space: Space, projectId: Project, folderId: Folder.nullable() }),
  start: z.strictObject({ space: Space, projectId: Project, folderId: Folder, isTrusted: z.boolean(), text: Text, mode: Mode, model: Pick, agent: Pick, papers: Papers, team: Team }),
  openBox: z.strictObject({ space: Space, projectId: Project }),
  startOpen: z.strictObject({ space: Space, projectId: Project, folderId: Folder, text: Text, mode: Mode, model: z.string().regex(/^[\w.-]{1,80}\/[\w@:./+-]{1,160}$/), isFine: z.boolean() }),
  say: z.strictObject({ space: Space, id: Id, text: Text, mode: Mode, model: Pick, papers: Papers, isFine: z.boolean().optional() }),
  answer: z.strictObject({ space: Space, id: Id, askId: z.string().min(1).max(200), how: z.enum(['once', 'always', 'no']), answers: z.record(z.string().max(2000), z.string().max(2000)).optional() }),
  stop: z.strictObject({ space: Space, id: Id }),
  noted: z.strictObject({ space: Space, id: Id }),
  keep: z.strictObject({ space: Space, id: Id, title: z.string().trim().max(LONGEST_TITLE).optional(), pinned: z.boolean().optional(), away: z.boolean().optional() }),
  hire: z.strictObject({
    space: Space, projectId: Project, folderId: Folder, everywhere: z.boolean(),
    name: z.string().trim().min(1).max(LONGEST_AGENT.name), about: z.string().trim().min(1).max(LONGEST_AGENT.about), instructions: z.string().trim().min(1).max(LONGEST_AGENT.instructions), may: z.enum(RIGHTS),
  }),
};
type Step = keyof typeof Asked;
const STEPS: Readonly<Record<string, Step>> = {
  '/api/toolbox': 'toolbox', '/api/chats/start': 'start', '/api/chats/open-box': 'openBox', '/api/chats/start-open': 'startOpen', '/api/chats/say': 'say', '/api/chats/answer': 'answer', '/api/chats/stop': 'stop', '/api/chats/noted': 'noted', '/api/chats/keep': 'keep', '/api/agents/new': 'hire',
};
export const CHAT_PATHS: readonly string[] = ['/api/chats', '/api/chat', '/api/waiting', ...Object.keys(STEPS)];

export type ChatDeskFace = Pick<ChatDesk, 'list' | 'waiting' | 'see' | 'pulse' | 'toolbox' | 'folder' | 'home' | 'forgetToolboxes' | 'begin' | 'beginOpen' | 'openBox' | 'say' | 'answer' | 'stop' | 'noted' | 'keep' | 'rearrange' | 'follow'>;

/** Everything about conversations. Whoever calls this has checked the setup, and that the request is a local one. */
export class ChatRoutes {
  readonly #desk: ChatDeskFace;
  readonly #isAllowed: (req: IncomingMessage) => boolean;
  #watchers = 0;
  constructor(desk: ChatDeskFace, isAllowed: (req: IncomingMessage) => boolean) { this.#desk = desk; this.#isAllowed = isAllowed; }

  async handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const space = url.searchParams.get('space') ?? '';
    try {
      if (req.method === 'GET' && url.pathname === '/api/chats') return json(res, 200, await this.#desk.list(space, url.searchParams.get('project') ?? ''));
      if (req.method === 'GET' && url.pathname === '/api/waiting') return json(res, 200, this.#desk.waiting(space));
      if (req.method === 'GET' && url.pathname === '/api/chat') return await this.#watch(res, space, url.searchParams.get('id') ?? '');
      const step = STEPS[url.pathname];
      if (req.method !== 'POST' || !step) return json(res, 404, { error: 'Not found.' });
      if (!this.#isAllowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
      return json(res, 200, await this.#do(step, await readBody(req, MAX_BODY).catch(() => null)));
    } catch (error) {
      if (error instanceof ChatTrouble) return json(res, error.status, { error: error.message });
      if (error instanceof z.ZodError) return json(res, 400, { error: `That could not be read. A message can be up to ${MAX_MESSAGE.toLocaleString('en')} characters.` });
      throw error;
    }
  }

  async #do(step: Step, body: unknown): Promise<unknown> {
    const desk = this.#desk;
    switch (step) {
      case 'toolbox': { const { space, projectId, folderId } = Asked.toolbox.parse(body); return desk.toolbox(space, projectId, folderId); }
      case 'start': { const { space, ...chat } = Asked.start.parse(body); return { id: await desk.begin(space, chat) }; }
      case 'openBox': { const { space, projectId } = Asked.openBox.parse(body); return desk.openBox(space, projectId); }
      case 'startOpen': { const { space, ...chat } = Asked.startOpen.parse(body); return { id: await desk.beginOpen(space, chat) }; }
      case 'say': { const { space, id, ...what } = Asked.say.parse(body); return desk.say(space, id, what); }
      case 'answer': { const { space, id, askId, ...reply } = Asked.answer.parse(body); desk.answer(space, id, askId, reply); return { ok: true }; }
      case 'stop': { const { space, id } = Asked.stop.parse(body); await desk.stop(space, id); return { ok: true }; }
      case 'noted': { const { space, id } = Asked.noted.parse(body); desk.noted(space, id); return { ok: true }; }
      case 'keep': { const { space, id, ...note } = Asked.keep.parse(body); await desk.keep(space, id, note); return { ok: true }; }
      case 'hire': {
        const { space, projectId, folderId, everywhere, ...agent } = Asked.hire.parse(body);
        const folder = await desk.folder(space, projectId, folderId); // also checks that the project is in this space
        const hired = await hire(agent, everywhere ? null : folder);
        desk.forgetToolboxes();
        return hired;
      }
    }
  }

  async #watch(res: ServerResponse, space: string, id: string): Promise<void> {
    if (!Id.safeParse(id).success) return json(res, 404, { error: 'No such chat.' });
    if (this.#watchers >= MOST_WATCHERS) return json(res, 429, { error: 'Too many windows are open.' });
    this.#watchers++;
    let isOpen = true;
    res.on('close', () => { isOpen = false; this.#watchers--; });
    let version = '';
    let baseVersion = '';
    let pulse = '';
    let lookedAt = 0;
    let sentAt = Date.now();
    headers(res, 200, 'text/event-stream');
    while (isOpen) {
      const now = Date.now();
      const beat = this.#desk.pulse(id);
      // A window that cannot keep up gets the newest state later, not a queue of old ones.
      if (!res.writableNeedDrain && (beat !== pulse || now - lookedAt > FILE_MS)) {
        pulse = beat;
        try {
          const seen = await this.#desk.see(space, id);
          if (seen.version !== version) {
            const view: ChatView = { info: seen.info, isCut: seen.isCut, run: seen.run, ...(seen.baseVersion === baseVersion ? {} : { base: seen.base }) };
            res.write(`event: chat\ndata: ${JSON.stringify(view)}\n\n`);
            ({ version, baseVersion } = seen);
            sentAt = now;
          }
        } catch (error) {
          if (!(error instanceof ChatTrouble)) console.error('[chat]', error);
          // 'gone' tells the page not to ask again.
          res.write(`event: ${error instanceof ChatTrouble ? 'gone' : 'trouble'}\ndata: ${JSON.stringify(error instanceof ChatTrouble ? error.message : 'This chat could not be read. Trying again.')}\n\n`);
          if (error instanceof ChatTrouble) break;
        }
        lookedAt = Date.now();
      }
      if (now - sentAt > HEARTBEAT_MS) { res.write(': still here\n\n'); sentAt = now; }
      await new Promise((resolve) => { setTimeout(resolve, PULSE_MS); });
    }
    if (isOpen) res.end();
  }
}
