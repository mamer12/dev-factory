import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { z } from 'zod';
import { ChatTrouble } from './chats.ts';
import { LONGEST_NEW } from '../shared/new-project.ts';
import type { AskEvent } from '../shared/types.ts';
import { Briefs, savedBetween } from './brief.ts';
import type { Meters } from './meters.ts';
import { CHAT_PATHS, type ChatDeskFace, ChatRoutes } from './chat-routes.ts';
import { MAX_QUESTION, type FollowUps } from './followup.ts';
import type { Cabinets } from './cabinet.ts';
import { MAX_THOUGHT } from '../shared/text.ts';
import { type IdeaDesk, IdeaTrouble } from './ideas.ts';
import { type LabelBook, LONGEST_PERSON, LONGEST_PROJECT } from './labels.ts';
import type { Office } from './office.ts';
import { SetupAnswers } from './preferences.ts';
import { headers, json, readBody } from './reply.ts';
import { MAIL_PATHS, type MailDeskFace, mail as mailRoutes } from './mail-routes.ts';
import { moveAlong } from './moves.ts';
import { PAPER_PATHS, type PaperDeskFace, papers as paperRoutes } from './paper-routes.ts';
import { ROUTINE_PATHS, type RoutineDeskFace, routines as routineRoutes } from './routine-routes.ts';
import { type SetupDesk, SetupError } from './setup.ts';
import { isSameUser } from './same-user.ts';
import type { Shelf } from './shelf.ts';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.glb': 'model/gltf-binary',
};
const POLL_MS = 2000;
const HEARTBEAT_MS = 15_000;
/** A long list of folders has to fit. */
const MAX_SETUP_BODY = 2 * 1024 * 1024;
const MAX_FILING = 64 * 1024;
const MAX_STREAMS = 8;
const ABOUT_AGENTS = new Set(['/api/live', '/api/brief', '/api/plan', '/api/cabinet', '/api/parcel', '/api/deliveries', '/api/names', '/api/projects/new', '/api/ideas', '/api/ideas/think', '/api/ideas/mark', '/api/ask', ...CHAT_PATHS, ...ROUTINE_PATHS, ...PAPER_PATHS, ...MAIL_PATHS]);
const Question = z.strictObject({ space: z.string().max(40), agentId: z.string().min(1).max(100), text: z.string().trim().min(1).max(MAX_QUESTION) });

const Filing = z.strictObject({
  space: z.string().max(40), how: z.enum(['kept', 'sent_back']).nullable(),
  parcels: z.array(z.strictObject({ agentId: z.string().min(1).max(100), at: z.number().positive() })).min(1).max(200),
});
const Naming = z.discriminatedUnion('what', [
  z.strictObject({ space: z.string().max(40), what: z.literal('project'), id: z.string().min(1).max(200), name: z.string().trim().max(LONGEST_PROJECT), group: z.string().trim().max(LONGEST_PROJECT) }),
  z.strictObject({ space: z.string().max(40), what: z.literal('person'), id: z.string().min(1).max(100), name: z.string().trim().max(LONGEST_PERSON) }),
]);
const Thought = z.strictObject({ space: z.string().max(40), listId: z.string().min(1).max(60), thought: z.string().trim().max(MAX_THOUGHT) });
const Marked = z.strictObject({ space: z.string().max(40), id: z.string().min(1).max(60), state: z.enum(['new', 'kept', 'no_thanks']) });
const NewProject = z.strictObject({ space: z.string().max(40), beside: z.string().min(1).max(200), name: z.string().trim().min(1).max(LONGEST_NEW.name), notes: z.string().trim().max(LONGEST_NEW.notes) });
const TypedFolder = z.strictObject({ path: z.string().trim().min(1).max(1000) });

export interface AppParts { office: Office; followUps: FollowUps; chats: ChatDeskFace; routines: RoutineDeskFace; papers: PaperDeskFace; mail: MailDeskFace; meters: Pick<Meters, 'plan'>; shelf: Pick<Shelf, 'file' | 'follow'>; cabinets: Pick<Cabinets, 'of'>; ideas: Pick<IdeaDesk, 'follow' | 'room' | 'think' | 'mark' | 'forgetLists'>; labels: Pick<LabelBook, 'project' | 'person' | 'follow'>; setup: Pick<SetupDesk, 'spaces' | 'state' | 'scan' | 'folder' | 'save' | 'create'>; webRoot: string }

const LOCAL = new Set(['127.0.0.1', 'localhost']);

/** Stops other websites from reaching this server through your browser (DNS rebinding, cross-site calls). */
export function isLocalRequest(req: Pick<IncomingMessage, 'headers'>): boolean {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (!LOCAL.has(host)) return false;
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none' && req.headers['sec-fetch-mode'] !== 'navigate') return false;
  const { origin } = req.headers;
  if (origin === undefined) return true;
  return URL.canParse(origin) && LOCAL.has(new URL(origin).hostname);
}

export function createApp({ office, followUps, chats, routines, papers, mail, meters, shelf, cabinets, ideas, labels, setup, webRoot }: AppParts): Server {
  const token = randomBytes(24).toString('base64url');
  const allowed = (req: IncomingMessage): boolean => {
    const given = Buffer.from(String(req.headers['x-office-token'] ?? ''));
    const wanted = Buffer.from(token);
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  };

  const chatRoutes = new ChatRoutes(chats, allowed);
  const briefs = new Briefs();
  let streams = 0;

  async function live(res: ServerResponse, spaceId: string): Promise<void> {
    if (!setup.spaces().some((s) => s.id === spaceId)) return json(res, 404, { error: 'No such space.' });
    if (streams >= MAX_STREAMS) return json(res, 429, { error: 'Too many windows are open.' });
    streams++;
    headers(res, 200, 'text/event-stream');
    let last = '';
    let sentAt = 0;
    let open = true;
    res.on('close', () => { open = false; streams--; });
    while (open) {
      try {
        const seen = await office.snapshot(spaceId);
        if (!seen) break; // the space was taken away in the setup
        const body = JSON.stringify(seen);
        if (body !== last) { res.write(`event: office\ndata: ${body}\n\n`); last = body; sentAt = Date.now(); }
      } catch (error) {
        console.error('[office]', error);
        res.write('event: trouble\ndata: "Could not read the agent files. Trying again."\n\n');
      }
      if (Date.now() - sentAt > HEARTBEAT_MS) { res.write(': still here\n\n'); sentAt = Date.now(); }
      await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
    }
    if (open) res.end();
  }

  async function brief(res: ServerResponse, space: string, project: string): Promise<void> {
    const folders = office.foldersOf(space, project);
    if (!folders) return json(res, 404, { error: 'No such project here.' });
    return json(res, 200, await briefs.of(folders));
  }

  async function cabinet(res: ServerResponse, space: string): Promise<void> {
    const seen = await office.snapshot(space);
    if (!seen) return json(res, 404, { error: 'No such space.' });
    return json(res, 200, await cabinets.of(seen.departments.map(({ id, name }) => ({ id, name, paths: (office.foldersOf(space, id) ?? []).map((f) => f.path) })), office.knownFolders()));
  }

  async function ideaRoom(res: ServerResponse, space: string, projectId: string): Promise<void> {
    const seen = await office.snapshot(space);
    const project = seen?.departments.find((d) => d.id === projectId);
    if (!seen || !project) return json(res, 404, { error: 'No such project here.' });
    return json(res, 200, ideas.room(space, project, seen.parcels, await briefs.of(office.foldersOf(space, projectId) ?? [])));
  }

  /** Costs a little of the person's plan, so it needs the token and only ever follows a press of the button. */
  async function changeIdeas(req: IncomingMessage, res: ServerResponse, what: 'think' | 'mark'): Promise<void> {
    if (!allowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
    const body: unknown = await readBody(req).catch(() => null);
    try {
      if (what === 'think') {
        const { space, listId, thought } = Thought.parse(body);
        return json(res, 200, await ideas.think(space, listId, thought));
      }
      const { space, id, state } = Marked.parse(body);
      if (!setup.spaces().some((s) => s.id === space)) return json(res, 404, { error: 'No such space.' });
      ideas.mark(space, id, state);
      return json(res, 200, { ok: true });
    } catch (error) {
      if (error instanceof IdeaTrouble) return json(res, error.status, { error: error.message });
      if (error instanceof z.ZodError) return json(res, 400, { error: `Write a thought of up to ${MAX_THOUGHT} characters.` });
      throw error;
    }
  }

  async function contents(res: ServerResponse, space: string, agentId: string): Promise<void> {
    const target = office.target(space, agentId);
    if (!target) return json(res, 404, { error: 'This agent has left the office.' });
    return json(res, 200, await savedBetween({ path: target.cwd, ownBranch: target.ownBranch }, target.agent.startedAt, target.agent.lastActiveAt));
  }

  /** Accepting a parcel only puts a tick next to it. Nothing is sent, merged or deleted. */
  async function file(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!allowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
    const parsed = Filing.safeParse(await readBody(req, MAX_FILING).catch(() => null));
    if (!parsed.success) return json(res, 400, { error: 'That could not be read. Nothing was changed.' });
    const { space, parcels, how } = parsed.data;
    const real = parcels.flatMap(({ agentId, at }) => { const t = office.target(space, agentId); return t ? [{ agentId, at: Math.min(at, t.agent.lastActiveAt) }] : []; });
    if (real.length < parcels.length) return json(res, 404, { error: 'One of these agents has left the office.' });
    shelf.file(space, real, how);
    return json(res, 200, { ok: true });
  }

  /** Your own names. Only the label changes: folders and sessions keep theirs. */
  async function giveName(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!allowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
    const parsed = Naming.safeParse(await readBody(req).catch(() => null));
    if (!parsed.success) return json(res, 400, { error: 'That name could not be used. Try a shorter one.' });
    const naming = parsed.data;
    const isHere = naming.what === 'project' ? office.foldersOf(naming.space, naming.id) !== null : office.target(naming.space, naming.id) !== undefined;
    if (!isHere) return json(res, 404, { error: naming.what === 'project' ? 'No such project here.' : 'This agent has left the office.' });
    if (naming.what === 'project') labels.project(naming.space, naming.id, naming.name, naming.group);
    else labels.person(naming.space, [naming.id, ...(office.target(naming.space, naming.id)?.otherRuns ?? [])], naming.name);
    return json(res, 200, { ok: true });
  }

  /** Makes a folder with a short note in it, only after a press of the button. */
  async function newProject(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!allowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
    const parsed = NewProject.safeParse(await readBody(req).catch(() => null));
    if (!parsed.success) return json(res, 400, { error: `Use a name of up to ${LONGEST_NEW.name} characters.` });
    const { space, beside, name, notes } = parsed.data;
    const next = await chats.home(space, beside).catch((error: unknown) => { if (error instanceof ChatTrouble) return null; throw error; });
    if (!next) return json(res, 404, { error: 'No such project here.' });
    try {
      const taken = (await office.snapshot(space))?.departments.map((d) => d.id) ?? [];
      return json(res, 200, { id: await setup.create(space, next, name, notes, taken) });
    } catch (error) {
      if (error instanceof SetupError) return json(res, 400, { error: error.message });
      throw error;
    }
  }

  async function ask(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!allowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
    const parsed = Question.safeParse(await readBody(req).catch(() => null));
    if (!parsed.success) return json(res, 400, { error: `Write a question of up to ${MAX_QUESTION} characters.` });
    const target = office.target(parsed.data.space, parsed.data.agentId);
    if (!target) return json(res, 404, { error: 'This agent has left the office.' });
    if (target.agent.reach === 'none') return json(res, 409, { error: `${target.agent.name} works in ${target.agent.tool ?? 'another tool'}. Ask there.` });
    headers(res, 200, 'application/x-ndjson');
    const events = followUps.ask(target, parsed.data.text);
    res.on('close', () => { if (!res.writableEnded) followUps.close(target.agent.id); });
    for await (const event of events) res.write(`${JSON.stringify(event satisfies AskEvent)}\n`);
    res.end();
  }

  /** The setup screens. Everything needs the page's token, looking around included, so no other site can start it. */
  async function change(req: IncomingMessage, res: ServerResponse, step: string): Promise<void> {
    if (!allowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
    try {
      if (step === 'scan') return json(res, 200, await setup.scan());
      const body = await readBody(req, MAX_SETUP_BODY).catch(() => null);
      if (step === 'folder') {
        const typed = TypedFolder.safeParse(body);
        return typed.success ? json(res, 200, await setup.folder(typed.data.path)) : json(res, 400, { error: 'Type the name of a folder.' });
      }
      const answers = SetupAnswers.safeParse(body);
      if (!answers.success) return json(res, 400, { error: 'Some answers could not be read. Nothing was changed.' });
      const before = setup.spaces().map((s) => s.id);
      await moveAlong(office, before, () => setup.save(answers.data), [papers, chats, labels, shelf, routines, ideas]);
      mail.forget(before.filter((id) => !setup.spaces().some((s) => s.id === id)));
      await chats.rearrange();
      ideas.forgetLists();
      chats.forgetToolboxes();
      return json(res, 200, { spaces: setup.spaces(), setup: setup.state() });
    } catch (error) {
      if (error instanceof SetupError) return json(res, 400, { error: error.message });
      throw error;
    }
  }

  async function page(res: ServerResponse, path: string): Promise<void> {
    const target = normalize(join(webRoot, path === '/' ? 'index.html' : path));
    if (!target.startsWith(webRoot + sep)) return json(res, 404, { error: 'Not found.' });
    const body = await readFile(target).catch(() => null);
    if (!body) return json(res, 404, { error: 'Not found.' });
    // The 3D models are large and never change under the same name.
    headers(res, 200, TYPES[extname(target)] ?? 'application/octet-stream', extname(target) === '.glb' ? { 'Cache-Control': 'private, max-age=604800' } : {});
    res.end(body);
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!isLocalRequest(req)) return json(res, 403, { error: 'Local use only.' });
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/') && !(await isSameUser(req.socket))) return json(res, 403, { error: 'Dev Factory belongs to another account on this computer.' });
    if (res.destroyed) return; // they left while we looked, and nobody would ever tell us again
    const at = `${req.method} ${url.pathname}`;
    // No agent file is opened before the person has been told what is read and has gone on.
    if (ABOUT_AGENTS.has(url.pathname) && !setup.state().done) return json(res, 403, { error: 'Finish the setup first.' });
    if (at === 'GET /api/spaces') return json(res, 200, { spaces: setup.spaces(), token, setup: setup.state() });
    if (at === 'GET /api/live') return live(res, url.searchParams.get('space') ?? '');
    if (at === 'GET /api/brief') return brief(res, url.searchParams.get('space') ?? '', url.searchParams.get('project') ?? '');
    if (at === 'GET /api/plan') return json(res, 200, await meters.plan());
    if (at === 'GET /api/parcel') return contents(res, url.searchParams.get('space') ?? '', url.searchParams.get('agent') ?? '');
    if (at === 'POST /api/deliveries') return file(req, res);
    if (at === 'GET /api/cabinet') return cabinet(res, url.searchParams.get('space') ?? '');
    if (at === 'GET /api/ideas') return ideaRoom(res, url.searchParams.get('space') ?? '', url.searchParams.get('project') ?? '');
    if (at === 'POST /api/ideas/think') return changeIdeas(req, res, 'think');
    if (at === 'POST /api/ideas/mark') return changeIdeas(req, res, 'mark');
    if (at === 'POST /api/projects/new') return newProject(req, res);
    if (at === 'POST /api/names') return giveName(req, res);
    if (CHAT_PATHS.includes(url.pathname)) return chatRoutes.handle(req, res, url);
    if (PAPER_PATHS.includes(url.pathname)) return paperRoutes(req, res, url, papers, allowed);
    if (MAIL_PATHS.includes(url.pathname)) return mailRoutes(mail, allowed, (id) => setup.spaces().some((s) => s.id === id), req, res, url);
    if (ROUTINE_PATHS.includes(url.pathname)) return routineRoutes(routines, allowed, req, res, url);
    if (at === 'POST /api/ask') return ask(req, res);
    if (at === 'POST /api/setup') return change(req, res, 'save');
    if (at === 'POST /api/setup/scan') return change(req, res, 'scan');
    if (at === 'POST /api/setup/folder') return change(req, res, 'folder');
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return page(res, decodeURIComponent(url.pathname));
    return json(res, 404, { error: 'Not found.' });
  }

  return createServer((req, res) => {
    route(req, res).catch((error: unknown) => {
      console.error('[http]', error);
      if (res.headersSent) res.end(); else json(res, 500, { error: 'Something went wrong. The details are in the terminal.' });
    });
  });
}
