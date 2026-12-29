import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { ChatTrouble } from './chats.ts';
import { json, readBody } from './reply.ts';
import { DOINGS, Draft, type RoutineDesk } from './routines.ts';

const MAX_BODY = 96 * 1024;
const Space = z.string().max(40);
const Save = z.strictObject({ space: Space, id: z.uuid().nullable(), routine: Draft });
const Act = z.strictObject({ space: Space, id: z.uuid(), what: z.enum(DOINGS) });

export const ROUTINE_PATHS: readonly string[] = ['/api/routines', '/api/routines/save', '/api/routines/act'];
export type RoutineDeskFace = Pick<RoutineDesk, 'list' | 'save' | 'act' | 'follow'>;

/** Whoever calls this has checked the setup, and that the request is a local one. */
export async function routines(desk: RoutineDeskFace, isAllowed: (req: IncomingMessage) => boolean, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const at = `${req.method} ${url.pathname}`;
  try {
    if (at === 'GET /api/routines') return json(res, 200, desk.list(url.searchParams.get('space') ?? ''));
    if (at !== 'POST /api/routines/save' && at !== 'POST /api/routines/act') return json(res, 404, { error: 'Not found.' });
    if (!isAllowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
    const body: unknown = await readBody(req, MAX_BODY).catch(() => null);
    if (at === 'POST /api/routines/save') { const { space, id, routine } = Save.parse(body); return json(res, 200, await desk.save(space, id, routine)); }
    const { space, id, what } = Act.parse(body);
    await desk.act(space, id, what);
    return json(res, 200, { ok: true });
  } catch (error) {
    if (error instanceof ChatTrouble) return json(res, error.status, { error: error.message });
    if (error instanceof z.ZodError) return json(res, 400, { error: 'Fill in a name, what should be done, and a time.' });
    throw error;
  }
}
