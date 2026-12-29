import type { IncomingMessage, ServerResponse } from 'node:http';

// Model files are unpacked by a small WebAssembly decoder, and their pictures are read back from memory as blobs.
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' blob:; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const MAX_BODY = 16 * 1024;

export function headers(res: ServerResponse, status: number, type: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': CSP, ...extra,
  });
}

export function json(res: ServerResponse, status: number, body: unknown): void {
  headers(res, status, 'application/json');
  res.end(JSON.stringify(body));
}

export async function readBytes(req: IncomingMessage, most: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > most) throw new Error('too big');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export const readBody = async (req: IncomingMessage, most = MAX_BODY): Promise<unknown> => JSON.parse((await readBytes(req, most)).toString('utf8'));
