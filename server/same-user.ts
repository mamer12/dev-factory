import { readFile } from 'node:fs/promises';
import type { Socket } from 'node:net';

const LISTS = ['/proc/net/tcp', '/proc/net/tcp6'];

/** Both ends of a connection, as this server sees it. */
export type Ends = Pick<Socket, 'remoteAddress' | 'remotePort' | 'localAddress' | 'localPort'>;
const CONNECTED = '01';
const AS_IPV6 = '0000000000000000FFFF0000';

/** Linux writes 127.0.0.1 as 0100007F, and puts the same address in a longer form in its other list. */
function inHex(address: string | undefined, port: number | undefined): string | null {
  const parts = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.exec(address ?? '')?.slice(1).map(Number);
  if (!parts || !port) return null;
  return `${parts.toReversed().map((n) => n.toString(16).padStart(2, '0')).join('')}:${port.toString(16).padStart(4, '0')}`.toUpperCase();
}

/**
 * The account behind a local connection, from one of Linux's own lists of connections. Address and port have to match at
 * both ends: someone else can use the same port number at another local address.
 */
export function accountIn(list: string, ends: Ends): number | null {
  const [client, server] = [inHex(ends.remoteAddress, ends.remotePort), inHex(ends.localAddress, ends.localPort)];
  if (!client || !server) return null;
  const is = (shown: string | undefined, wanted: string): boolean => shown === wanted || shown === AS_IPV6 + wanted;
  for (const row of list.split('\n').slice(1)) {
    const [, local, remote, state, , , , uid] = row.trim().split(/\s+/);
    if (state === CONNECTED && uid && is(local, client) && is(remote, server)) return Number(uid);
  }
  return null;
}

/**
 * Other people with an account on this computer can reach this address too. They must not read your chats or start
 * agents as you. Only Linux tells who is behind a connection; elsewhere this cannot be checked and everyone local gets in.
 * On Linux, a connection that cannot be found is turned away.
 */
export async function isSameUser(ends: Ends, own = process.getuid?.()): Promise<boolean> {
  if (process.platform !== 'linux' || own === undefined) return true;
  for (const path of LISTS) {
    const account = accountIn(await readFile(path, 'utf8').catch(() => ''), ends);
    if (account !== null) return account === own;
  }
  return false;
}
