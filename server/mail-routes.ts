import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { MailDesk } from './mail.ts';
import { json, readBody } from './reply.ts';

const Choose = z.strictObject({ space: z.string().max(40), isOn: z.boolean() });

export const MAIL_PATHS: readonly string[] = ['/api/mail', '/api/mail/choose'];
export type MailDeskFace = Pick<MailDesk, 'look' | 'choose' | 'forget'>;

/** Whoever calls this has checked the setup, and that the request is a local one. Even looking needs the page's token. */
export async function mail(desk: MailDeskFace, isAllowed: (req: IncomingMessage) => boolean, isSpace: (id: string) => boolean, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const at = `${req.method} ${url.pathname}`;
  if (at !== 'GET /api/mail' && at !== 'POST /api/mail/choose') return json(res, 404, { error: 'Not found.' });
  if (!isAllowed(req)) return json(res, 403, { error: 'Reload the page and try again.' });
  if (at === 'GET /api/mail') {
    const space = url.searchParams.get('space') ?? '';
    return isSpace(space) ? json(res, 200, desk.look(space)) : json(res, 404, { error: 'No such space.' });
  }
  const choice = Choose.safeParse(await readBody(req).catch(() => null));
  if (!choice.success) return json(res, 400, { error: 'That could not be read. Nothing was changed.' });
  const { space, isOn } = choice.data;
  if (!isSpace(space)) return json(res, 404, { error: 'No such space.' });
  desk.choose(space, isOn);
  return json(res, 200, desk.look(space));
}
