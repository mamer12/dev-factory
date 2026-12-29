import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { ChatTrouble } from './chats.ts';
import { MAX_PAPER, type PaperDesk } from './papers.ts';
import { headers, json, readBody, readBytes } from './reply.ts';

export const PAPER_PATHS: readonly string[] = ['/api/papers', '/api/paper', '/api/paper/file', '/api/papers/remove'];
export type PaperDeskFace = Pick<PaperDesk, 'list' | 'add' | 'see' | 'file' | 'remove' | 'hand' | 'follow'>;
const Which = z.strictObject({ space: z.string().max(40), id: z.uuid() });

/** Whoever calls this has checked the setup, and that the request is a local one. */
export async function papers(req: IncomingMessage, res: ServerResponse, url: URL, desk: PaperDeskFace, isAllowed: (req: IncomingMessage) => boolean): Promise<void> {
  const of = (name: string): string => url.searchParams.get(name) ?? '';
  const at = `${req.method} ${url.pathname}`;
  try {
    if (at === 'GET /api/papers') return json(res, 200, await desk.list(of('space'), of('project')));
    if (at === 'GET /api/paper') return json(res, 200, await desk.see(of('space'), of('id')));
    if (at === 'GET /api/paper/file') {
      const { type, bytes } = await desk.file(of('space'), of('id'));
      headers(res, 200, type, { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'self'", 'Content-Length': String(bytes.length) });
      res.end(bytes);
      return;
    }
    if (at !== 'POST /api/papers' && at !== 'POST /api/papers/remove') return json(res, 404, { error: 'Not found.' });
    if (!isAllowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
    if (at === 'POST /api/papers/remove') {
      const { space, id } = Which.parse(await readBody(req).catch(() => null));
      desk.remove(space, id);
      return json(res, 200, { ok: true });
    }
    const bytes = await readBytes(req, MAX_PAPER).catch(() => null);
    if (!bytes) { res.setHeader('Connection', 'close'); return json(res, 413, { error: `A document can be up to ${MAX_PAPER / 1024 / 1024} MB.` }); }
    return json(res, 200, await desk.add(of('space'), of('project'), of('name').slice(0, 1000), bytes));
  } catch (error) {
    if (error instanceof ChatTrouble) return json(res, error.status, { error: error.message });
    if (error instanceof z.ZodError) return json(res, 400, { error: 'That could not be read.' });
    throw error;
  }
}
