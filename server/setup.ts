import { mkdir, realpath, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { folderName } from '../shared/new-project.ts';
import type { Found, FoundProject, Setup, SpaceInfo } from '../shared/types.ts';
import type { AgentSource } from './adapter/types.ts';
import { expand, folderOf, isHidden, parseConfig, slug } from './config.ts';
import { Folders } from './folders.ts';
import type { Office } from './office.ts';
import { applySetup, place, type Preferences, type PreferencesFile, type SetupAnswers } from './preferences.ts';
import { asProject, isOwnWork, ownFolder, scan } from './scan.ts';

/** What the page may say when an answer cannot be used. */
export class SetupError extends Error {}

/** Holds the person's choices, looks for projects when asked to, and hands new choices to the office. */
export class SetupDesk {
  readonly #office: Pick<Office, 'use'>;
  readonly #source: Pick<AgentSource, 'projects'>;
  readonly #file: Pick<PreferencesFile, 'write'>;
  readonly #home: string;
  #now: Preferences;
  /** Only folders that were found here, or typed in and checked, can be given a place. */
  #seen: ReadonlySet<string> = new Set();

  constructor(office: Pick<Office, 'use'>, source: Pick<AgentSource, 'projects'>, file: Pick<PreferencesFile, 'write'>, start: Preferences, home = homedir()) {
    this.#office = office;
    this.#source = source;
    this.#file = file;
    this.#now = start;
    this.#home = home;
  }

  spaces(): SpaceInfo[] { return this.#now.office.spaces.map(({ id, name, look }) => ({ id, name, look })); }
  state(): Setup { return { done: this.#now.setupAt !== null, callMe: this.#now.callMe, packs: [...this.#now.packs], tools: [...this.#now.tools], world: this.#now.world }; }

  async scan(): Promise<Found> {
    const found = await scan(this.#now.office, await this.#source.projects(), new Folders((path) => isHidden(this.#now.office, path)), this.#home);
    this.#seen = new Set([...this.#seen, ...found.projects.map((p) => p.path)]);
    return found;
  }

  /** Any ordinary folder can be a project, not only ones with git. */
  async folder(typed: string): Promise<FoundProject> {
    const wanted = resolve(expand(typed.trim()));
    if (!isOwnWork(this.#home, wanted)) throw new SetupError('Choose a folder inside your home folder.');
    const info = await stat(wanted).catch(() => null);
    if (!info?.isDirectory()) throw new SetupError('There is no folder with that name.');
    const path = await ownFolder(this.#home, wanted);
    if (!path) throw new SetupError('That folder is a link to somewhere outside your home folder.');
    const { office } = this.#now;
    if (isHidden({ ...office, hide: office.hide.filter((h) => folderOf(h) !== path) }, path)) throw new SetupError('That folder is inside one you left out.');
    this.#seen = new Set([...this.#seen, path]);
    return asProject(office, this.#home, path, info.mtimeMs, 0);
  }

  /** A new project in its own folder, next to the one it grew out of. Nothing that exists is touched. Gives back its id. */
  async create(space: string, beside: string, typed: string, notes: string, taken: readonly string[] = []): Promise<string> {
    const name = typed.replace(/\s+/g, ' ').trim();
    const [folder, id] = [folderName(name), slug(name)];
    if (!folder) throw new SetupError('Use a name with at least one letter or number.');
    const isSpace = (): boolean => this.#now.office.spaces.some((s) => s.id === space);
    if (!isSpace()) throw new SetupError('No such space.');
    // Two projects with one name would share an office, with their chats and ideas.
    const isTaken = (): boolean => taken.includes(id) || this.#now.office.spaces.some((s) => s.id === space && s.departments.some((d) => slug(d.name) === id));
    if (isTaken()) throw new SetupError('There is already a project with that name. Pick another one.');
    const [home, parent] = await Promise.all([this.#home, dirname(beside)].map((p) => realpath(p).catch(() => null)));
    if (!home || !parent || (parent !== home && !isOwnWork(home, parent))) throw new SetupError('The folder around this project is not in your own home folder, so nothing was made.');
    const path = join(parent, folder);
    if (isHidden(this.#now.office, path)) throw new SetupError('That place is one you left out.');
    try { await mkdir(path); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new SetupError(`There is already something called “${folder}” there. Pick another name.`);
      console.error('[setup]', error);
      throw new SetupError('The folder could not be made. Nothing was changed.');
    }
    const note = join(path, 'README.md');
    let isOurs = true;
    try {
      // A half-written note is ours too. Only one that somebody else put there is not.
      await writeFile(note, `# ${name}\n\n${notes.trim()}\n`, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => { isOurs = error.code !== 'EEXIST'; throw error; });
      if (!isSpace()) throw new Error('The space was taken away meanwhile.');
      if (isTaken()) throw new Error('Another project took the name meanwhile.');
      const next: Preferences = { ...this.#now, office: parseConfig(place(this.#now.office, path, space, name)) };
      this.#file.write(next);
      this.#now = next;
    } catch (error) {
      console.error('[setup]', error);
      // Only what was just made goes away again. A folder with anything else in it stays.
      if (isOurs) await unlink(note).catch(() => undefined);
      await rmdir(path).catch(() => undefined);
      throw new SetupError('The project could not be saved, so nothing was changed.');
    }
    this.#office.use(this.#now.office);
    return id;
  }

  save(answers: SetupAnswers): void {
    if (answers.placed.some((p) => !this.#seen.has(p.path))) throw new SetupError('Search again, then choose from the list.');
    const next = applySetup(this.#now, answers);
    this.#file.write(next);
    this.#now = next;
    this.#office.use(next.office);
  }
}
