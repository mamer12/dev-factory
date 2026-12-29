import { useStore } from './store.ts';

/** The server answered, and said no. */
export class Refused extends Error { constructor(readonly status: number, message: string) { super(message); } }

export async function send<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Refused(response.status, body.error ?? 'That did not work. Try again.');
  return body;
}
export const post = <T>(path: string, body: object): Promise<T> => send<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Office-Token': useStore.getState().token }, body: JSON.stringify(body) });
export const said = (error: unknown): string => (error instanceof Error ? error.message : 'That did not work. Try again.');
