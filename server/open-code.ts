/** Starts OpenCode for one chat: only on this computer, behind its own password, and gone when the chat closes. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import type { ChatMode, Company } from '../shared/types.ts';
import { clean, hideSecrets } from '../shared/text.ts';
import { endCommandsOf, makeRoom, type Room } from './guard.ts';

type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
export const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);

/** A way to talk to one running OpenCode. */
export interface Link {
  call(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<unknown>;
  /** Everything that happens, until it ends. */
  events(hear: (type: string, about: Json) => void): Promise<void>;
  /** Lets exactly this command run, once. Nothing else gets past the shell it was given. */
  allow(command: string): void;
  /** Takes back every yes that was not used. */
  forget(): void;
  close(): void;
}
export interface LaunchPlan { cwd: string; mode: ChatMode; /** "company/model", also used for the small jobs, so nothing goes to anyone else. */ model: string | null }
export type Launch = (plan: LaunchPlan) => Promise<Link>;

const STARTS_WITHIN_MS = 20_000;
const ANSWERS_WITHIN_MS = 30_000;
const DIES_WITHIN_MS = 2000;
const USER = 'opencode';
const THAT_START = ['opencode.json', 'opencode.jsonc', 'plugin', 'plugins', 'tool', 'tools'];
const OWN_SETTINGS = ['.opencode', 'opencode.json', 'opencode.jsonc'];

/** Where OpenCode is installed, or null. */
export function findOpenCode(env: NodeJS.ProcessEnv = process.env): string | null {
  const folders = [...(env.PATH ?? '').split(delimiter).filter(isAbsolute), join(homedir(), '.opencode/bin')];
  return folders.map((f) => join(f, 'opencode')).find((path) => { try { accessSync(path, constants.X_OK); return true; } catch { return false; } }) ?? null;
}

/**
 * A project, or a folder above it, can bring OpenCode settings of its own. Plugins named there start at once, whatever
 * the switches against it say (tried with 1.18.9), so such a project is not opened from here at all.
 */
export function ownSettings(cwd: string, home = homedir()): string | null {
  const starts = [cwd, ...(existsSync(cwd) ? [realpathSync(cwd)] : [])];
  for (const start of starts) {
    for (let at = start; ; at = dirname(at)) {
      // Your home folder holds OpenCode itself and your own settings.
      const found = at === home ? undefined : OWN_SETTINGS.find((name) => existsSync(join(at, name)));
      if (found) return join(at, found);
      if (dirname(at) === at) break;
    }
  }
  return null;
}

/** Things in your own ~/.opencode are loaded even with empty settings, and can start programs. */
export const startsAnyway = (home = homedir()): boolean => THAT_START.some((name) => existsSync(join(home, '.opencode', name)));

/** In a new settings folder OpenCode first installs packages from the internet, and freezes over it when it has work to do meanwhile. */
const isSetUp = (env: NodeJS.ProcessEnv): boolean => existsSync(join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode', 'node_modules'));

/** Your keys for the companies go along. Anything that would change how OpenCode itself behaves does not. */
export function envFor(env: NodeJS.ProcessEnv, { model, mode }: Pick<LaunchPlan, 'model' | 'mode'>, password: string, { settings, shell }: Pick<Room, 'settings' | 'shell'>, isReady = isSetUp(env)): NodeJS.ProcessEnv {
  const kept = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('OPENCODE')));
  return {
    ...kept,
    // A program in the project must not be found before the real one.
    PATH: (env.PATH ?? '').split(delimiter).filter(isAbsolute).join(delimiter),
    OPENCODE_SERVER_PASSWORD: password, OPENCODE_SERVER_USERNAME: USER, OPENCODE_PURE: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_SHARE: '1',
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ share: 'disabled', autoupdate: false, shell, lsp: false, formatter: false, ...(model ? { model, small_model: model } : {}) }),
    SHELL: shell,
    // Your own OpenCode settings can start programs too, and "only look" means that nothing runs.
    ...(mode === 'look' || !isReady ? { XDG_CONFIG_HOME: settings } : {}),
  };
}

/**
 * A port nobody uses. OpenCode takes 4096 whenever that is free, also when told to pick any, so the next chat would
 * get the address of the last one, together with its dead connections.
 */
export const freePort = (): Promise<number> => new Promise((found, fail) => {
  const probe = createServer().once('error', fail);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address() as { port: number }; probe.close(() => found(port)); });
});

export const launch: Launch = async ({ cwd, mode, model }) => {
  const program = findOpenCode();
  if (!program) throw new Error('OpenCode is not installed.');
  const password = randomBytes(32).toString('hex');
  const port = await freePort();
  const room = makeRoom();
  const child = spawn(program, ['serve', '--pure', '--port', String(port), '--hostname', '127.0.0.1'], { cwd, env: envFor(process.env, { mode, model }, password, room), stdio: ['ignore', 'pipe', 'pipe'] });
  const gone = new AbortController();
  const close = (): void => {
    if (gone.signal.aborted) return;
    gone.abort();
    endCommands();
    child.kill();
    setTimeout(kill, DIES_WITHIN_MS).unref();
  };
  const endCommands = (isLast = false): void => { if (child.pid && child.exitCode === null && child.signalCode === null) endCommandsOf(child.pid, isLast); };
  const kill = (): void => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); };
  const leave = (): void => { endCommands(true); kill(); room.remove(); };
  process.on('exit', leave); // never left behind, not even one that is frozen and does not listen
  child.once('error', () => { process.off('exit', leave); room.remove(); }); // it never started, so it never ends either
  child.once('exit', () => { process.off('exit', leave); close(); room.remove(); });
  child.stderr.on('data', (d: Buffer) => { console.error('[opencode]', hideSecrets(d.toString().trimEnd())); });
  const base = await new Promise<string>((found, fail) => {
    let said = '';
    const timer = setTimeout(() => fail(new Error('OpenCode took too long to start.')), STARTS_WITHIN_MS);
    child.once('error', fail);
    child.once('exit', () => { clearTimeout(timer); fail(new Error('OpenCode stopped while it was starting.')); });
    child.stdout.on('data', (d: Buffer) => {
      if (said.length > 20_000) return;
      said += d.toString();
      const address = /listening on (http:\/\/127\.0\.0\.1:\d{1,5})\b/.exec(said)?.[1];
      if (address) { clearTimeout(timer); found(address); }
    });
  }).catch((error: unknown) => { close(); throw error; });

  const headers = { authorization: `Basic ${Buffer.from(`${USER}:${password}`).toString('base64')}`, 'content-type': 'application/json' };
  const link: Link = {
    close, allow: room.allow, forget: room.forget,
    async call(method, path, body) {
      const res = await fetch(base + path, { method, headers, redirect: 'error', signal: AbortSignal.any([gone.signal, AbortSignal.timeout(ANSWERS_WITHIN_MS)]), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const text = await res.text();
      if (!res.ok) throw new Error(`OpenCode answered ${res.status} to ${method} ${path.replace(/(ses|per|que|msg)_\w+/g, '$1')}: ${hideSecrets(text.slice(0, 300))}`);
      return text ? JSON.parse(text) as unknown : null;
    },
    async events(hear) {
      const res = await fetch(`${base}/event`, { headers, redirect: 'error', signal: gone.signal });
      if (!res.ok || !res.body) throw new Error(`OpenCode answered ${res.status} to its own news.`);
      const reader = new TextDecoder();
      let held = '';
      for await (const piece of res.body) {
        held += reader.decode(piece as Uint8Array, { stream: true });
        for (let end = held.indexOf('\n\n'); end >= 0; end = held.indexOf('\n\n')) {
          const data = held.slice(0, end).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n');
          held = held.slice(end + 2);
          if (!data) continue;
          const event: unknown = JSON.parse(data);
          if (isObject(event) && isObject(event.properties)) hear(str(event.type), event.properties);
        }
      }
    },
  };
  try {
    // Without our shell some commands would run unasked, so then there is no chat at all.
    const settings = await link.call('GET', '/config');
    if (!isObject(settings) || settings.shell !== room.shell) throw new Error('This OpenCode did not take over the guarded shell.');
    return link;
  } catch (error) { close(); throw error; }
};

const MOST_MODELS = 1000;
const ID = /^[\w@:./+-]{1,160}$/;
const isHere = (address: unknown): boolean => { try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(str(address)).hostname); } catch { return false; } };

/** Who can answer, and what they ask for it. The list comes with keys in it, so only the fields named here are ever taken out. */
export function companiesIn(answer: unknown): Company[] {
  return list(isObject(answer) ? answer.providers : null).flatMap((p): Company[] => {
    const id = str(p.id);
    const models = Object.entries(isObject(p.models) ? p.models : {}).filter((m): m is [string, Json] => isObject(m[1])).filter(([key, m]) => ID.test(key) && m.status !== 'deprecated' && (!isObject(m.capabilities) || m.capabilities.toolcall !== false))
      .slice(0, MOST_MODELS).map(([key, m]) => {
        const cost = isObject(m.cost) ? m.cost : {};
        return { id: `${id}/${key}`, name: clean(m.name, 60) || clean(key, 60), inUsd: num(cost.input), outUsd: num(cost.output), room: num(isObject(m.limit) ? m.limit.context : 0) };
      }).toSorted((a, b) => a.name.localeCompare(b.name));
    return /^[\w.-]{1,80}$/.test(id) && models.length ? [{ id, name: clean(p.name, 60) || id, isHere: isObject(p.options) && isHere(p.options.baseURL), models }] : [];
  });
}

/** Asked from an empty folder, so no project has a say in it. Nothing is sent to any company. */
export async function askCompanies(start: Launch = launch): Promise<Company[]> {
  const cwd = join(mkdtempSync(join(tmpdir(), 'dev-factory-')), 'empty');
  mkdirSync(cwd);
  try {
    const link = await start({ cwd, mode: 'ask', model: null });
    try { return companiesIn(await link.call('GET', '/config/providers')); } finally { link.close(); }
  } finally { rmSync(dirname(cwd), { recursive: true, force: true }); }
}
