import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homeFolder } from './keep.ts';

/** When a program started, so a number that Linux gave to a new program later is not mistaken for the old one. */
function startOf(pid: number): string | null {
  try { process.kill(pid, 0); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EPERM') return null; }
  if (process.platform !== 'linux') return '';
  try { const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? ''; } catch { return null; }
}

/** Two copies of the app share one folder. Only one of them may start routines, and the other takes over when it is gone. */
export function isTheOne(path = join(homeFolder(), 'routines.lock'), pid = process.pid): boolean {
  const mine = `${pid} ${startOf(pid) ?? ''}`;
  try {
    const held = readFileSync(path, 'utf8').trim();
    if (held === mine.trim()) return true;
    const [other, start] = held.split(' ');
    if (Number(other) > 0 && startOf(Number(other)) === (start ?? '')) return false;
  } catch { /* nobody holds it yet */ }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, mine, { mode: 0o600 });
  return true;
}
