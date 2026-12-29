import { execFile } from 'node:child_process';
import type { Brief, Change, Contents } from '../shared/types.ts';
import { clean, redact } from '../shared/text.ts';

const FRESH_FOR = 20_000;
const TIMEOUT_MS = 4000;
const CHANGES = 5;
const MOST_FOLDERS = 6;
const MOST_COUNTED = 200;
const SLACK_MS = 60_000;

/** Asks git for its own records only. Nothing is written, no hook runs, and no file content is read. */
function git(folder: string, args: readonly string[]): Promise<string> {
  const safe = ['-C', folder, '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'log.showSignature=false', '--no-pager', ...args];
  return new Promise((resolve) => {
    execFile('git', safe, { timeout: TIMEOUT_MS, maxBuffer: 1024 * 1024, env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' } }, (error, out) => resolve(error ? '' : out));
  });
}

/** Branch names look like paths, so the usual cleaning would hide them. Secrets are still removed. */
export function branchName(raw: string): string {
  const plain = /^[\p{L}\p{N}._/@+#-]{1,120}/u.exec(raw.trim())?.[0] ?? '';
  const hidden = redact(plain);
  return /\[(secret|email)\]|\[hidden\]/.test(hidden) ? '[hidden]' : plain;
}

const rows = (out: string): string[][] => out.split('\n').filter(Boolean).map((line) => line.split('\t'));

interface Folder { current: string; branches: { name: string; at: number }[]; changes: Change[]; unsaved: number }

/** A repository can have copies in two spaces. `ownBranch` keeps to the branch of this copy, so neither shows the other's work. */
export interface GitFolder { path: string; ownBranch: boolean }

async function read({ path: folder, ownBranch }: GitFolder): Promise<Folder> {
  const head = await git(folder, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const [refs, log, status] = await Promise.all([
    ownBranch && !head.trim() ? '' : git(folder, ['for-each-ref', '--sort=-committerdate', '--count=3', '--format=%(refname:short)%09%(committerdate:unix)', ownBranch ? `refs/heads/${head.trim()}` : 'refs/heads']),
    git(folder, ['log', ownBranch ? 'HEAD' : '--branches', '--no-merges', `-${CHANGES}`, '--date-order', '--format=%ct%x09%s', '--', '.']),
    git(folder, ['status', '--porcelain', '--untracked-files=no', '--ignore-submodules=all']),
  ]);
  return {
    current: branchName(head),
    branches: rows(refs).map(([name = '', at = '0']) => ({ name: branchName(name), at: Number(at) * 1000 })),
    changes: rows(log).map(([at = '0', ...what]) => ({ at: Number(at) * 1000, what: clean(what.join(' '), 110) })).filter((c) => c.what),
    unsaved: status.split('\n').filter(Boolean).length,
  };
}

/** What was saved to git in a folder while a job ran. It may include other people's work, so it is never called proof. */
export async function savedBetween({ path: folder, ownBranch }: GitFolder, from: number, to: number): Promise<Contents> {
  const log = await git(folder, ['log', ownBranch ? 'HEAD' : '--branches', '--no-merges', `-${MOST_COUNTED}`, '--date-order', `--since=${new Date(from).toISOString()}`, `--until=${new Date(to + SLACK_MS).toISOString()}`, '--format=%ct%x09%s', '--', '.']);
  const all = rows(log).map(([at = '0', ...what]) => ({ at: Number(at) * 1000, what: clean(what.join(' '), 110) }));
  return { changes: all.filter((c) => c.what).slice(0, CHANGES), total: all.length };
}

const newest = <T extends { at: number }>(items: readonly T[]): T[] => items.toSorted((a, b) => b.at - a.at);

/** What changed in a project lately, from git. Asked for only when someone looks at that project. */
export class Briefs {
  readonly #kept = new Map<string, { at: number; brief: Promise<Brief> }>();

  of(folders: readonly GitFolder[], now = Date.now()): Promise<Brief> {
    const some = folders.slice(0, MOST_FOLDERS);
    const key = JSON.stringify(some);
    const kept = this.#kept.get(key);
    if (kept && now - kept.at < FRESH_FOR) return kept.brief;
    const brief = Promise.all(some.map(read)).then((all): Brief => {
      const latest = newest(all.flatMap((f) => f.branches))[0] ?? null;
      const main = all.find((f) => latest && f.branches.some((b) => b.name === latest.name && b.at === latest.at)) ?? all[0];
      return { latest, current: main?.current ?? '', unsaved: all.reduce((n, f) => n + f.unsaved, 0), changes: newest(all.flatMap((f) => f.changes)).slice(0, CHANGES) };
    });
    this.#kept.set(key, { at: now, brief });
    return brief;
  }
}
