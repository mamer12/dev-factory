import { lstat, readFile } from 'node:fs/promises';
import { cpus, loadavg } from 'node:os';
import { basename, join } from 'node:path';
import type { Agent, Department, Filed, Handover, Level, Parcel, Rank, Snapshot, State } from '../shared/types.ts';
import type { AgentSource, SessionRecord, SubagentRecord } from './adapter/types.ts';
import type { GitFolder } from './brief.ts';
import { expand, isHidden, placeFor, searchIn, type OfficeConfig, type Place } from './config.ts';
import { Folders } from './folders.ts';
import { entry, type LabelBook, type Labels, LONGEST_PERSON, LONGEST_PROJECT, NO_LABELS } from './labels.ts';
import type { NameBook } from './people.ts';
import { activityName, clean, modelName, roleName } from '../shared/text.ts';
import { toolName } from '../shared/tools.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const WORKING_WITHIN = MINUTE;
const STILL_WORKING_WITHIN = 3 * MINUTE;
/** An unfinished helper this silent was cut off and will not come back. */
const LOST_AFTER = 30 * MINUTE;
const HELPER_LEAVES_AFTER = 10 * MINUTE;
const MEMBER_LEAVES_AFTER = 24 * HOUR;
const HANDOVERS_KEPT = 30;
/** Someone with this many helpers runs a team, even when none of them is a person. */
const TEAM_OF_BOTS = 3;
const UNTITLED = /^(new session.*|untitled.*|)$/i;

export interface AskTarget { sessionId: string; cwd: string; model: string; agent: Agent; leadName: string; helperTask: string | null; space: string; ownBranch: boolean; /** Earlier runs of the same job. */ otherRuns: readonly string[] }

interface Desk { agent: Agent; endedAt: number | null; /** When they were last here for sure. null while they are expected back. */ leftAt: number | null }
interface Built { departments: Department[]; handovers: Handover[]; parcels: Parcel[]; targets: Map<string, AskTarget> }

/** Where a conversation belongs. */
export interface Seated { projectId: string; session: SessionRecord }

interface Rules { config: OfficeConfig; folders: Folders }
const rulesFrom = (config: OfficeConfig): Rules => ({ config, folders: new Folders((path) => isHidden(config, path)) });

/** What the person decided about the things the office shows. */
const NEEDS = { answer: 'Waiting for your answer before going on', look: 'Stopped before it was done' } as const;

export interface Keeps { filed: (space: string, agentId: string, endedAt: number) => Filed; labels: Pick<LabelBook, 'of'>; /** What a conversation run by this app needs from the person. */ needs?: (sessionId: string, lastActiveAt: number) => 'answer' | 'look' | null; /** Where chats are read from. They stay readable when a tool is switched off for the town. */ talks?: Pick<AgentSource, 'sessions'> }

export class Office {
  readonly #source: AgentSource;
  /** Replaced as a whole, so one look around never mixes old and new choices. */
  #rules: Rules;
  readonly #names: NameBook;
  /** Who can be asked, per space: a space can only reach its own people. */
  readonly #targets = new Map<string, Map<string, AskTarget>>();

  readonly #paths = new Map<string, ReadonlyMap<string, readonly GitFolder[]>>();

  readonly #filed: Keeps['filed'];
  readonly #labels: Keeps['labels'];
  readonly #needs: NonNullable<Keeps['needs']>;

  readonly #known = new Set<string>();
  readonly #talks: Pick<AgentSource, 'sessions'>;

  constructor(source: AgentSource, config: OfficeConfig, names: NameBook, keeps: Partial<Keeps> = {}) {
    this.#source = source;
    this.#talks = keeps.talks ?? source;
    this.#filed = keeps.filed ?? (() => null);
    this.#labels = keeps.labels ?? { of: () => NO_LABELS };
    this.#needs = keeps.needs ?? (() => null);
    this.#rules = rulesFrom(config);
    this.#names = names;
  }

  /** Takes new choices. Nobody from the old arrangement can be reached until the next look around. */
  use(config: OfficeConfig): void {
    this.#rules = rulesFrom(config);
    this.#targets.clear();
    this.#paths.clear();
  }

  /** The project folders behind an office, or null when this space has no such office. */
  foldersOf(space: string, departmentId: string): readonly GitFolder[] | null {
    return this.#paths.get(space)?.get(departmentId) ?? null;
  }

  /** Every folder seen so far, in any space. For checks only, never to be shown. */
  knownFolders(): readonly string[] { return [...this.#known]; }

  target(space: string, agentId: string): AskTarget | undefined {
    return this.#targets.get(space)?.get(agentId);
  }

  /** Every conversation you can go on with in a space since a moment, with its project. Hidden folders stay out. */
  async conversations(space: string, since: number): Promise<Seated[]> {
    const rules = this.#rules;
    const placed = await Promise.all((await this.#talks.sessions(since)).map(async (session) => ({ session, place: await this.#place(rules, session.cwd) })));
    return placed.flatMap(({ session, place }) => (place && place !== 'hidden' && place.spaceId === space && (!session.tool || session.tool === 'opencode') ? [{ projectId: place.departmentId, session }] : []));
  }

  /** Every folder seen so far that has a place, with that place. */
  async layout(): Promise<{ path: string; space: string; projectId: string }[]> {
    const all = await Promise.all([...this.#known].map(async (path) => ({ path, place: await this.placeOf(path) })));
    return all.flatMap(({ path, place }) => (place ? [{ path, ...place }] : []));
  }

  /** Where a folder belongs right now, or null when it has no place or is hidden. */
  async placeOf(cwd: string): Promise<{ space: string; projectId: string } | null> {
    const place = await this.#place(this.#rules, cwd);
    return place && place !== 'hidden' ? { space: place.spaceId, projectId: place.departmentId } : null;
  }

  /** An extra working copy joins its main project, but never moves to another space, and is hidden along with it. */
  async #place({ config, folders }: Rules, cwd: string, split = new Set<string>()): Promise<Place | 'hidden' | null> {
    if (isHidden(config, cwd)) return 'hidden';
    const main = await folders.mainOf(cwd);
    if (isHidden(config, main)) return 'hidden';
    const own = placeFor(config, cwd);
    const joined = placeFor(config, main);
    if (!own || joined?.spaceId === own.spaceId) return joined;
    split.add(main).add(cwd);
    return own;
  }

  async snapshot(spaceId: string, now = Date.now()): Promise<Snapshot | null> {
    const rules = this.#rules;
    const space = rules.config.spaces.find((s) => s.id === spaceId);
    if (!space) return null;
    const { roots, singles } = searchIn(rules.config, spaceId);
    const [projects, sessions, folders] = await Promise.all([
      this.#source.projects(), this.#source.sessions(now - rules.config.showDays * 24 * HOUR), rules.folders.find(roots, singles),
    ]);
    for (const path of [...projects.map((p) => p.cwd), ...sessions.map((s) => s.cwd), ...folders.map((f) => f.path)]) this.#known.add(path);
    const rooms = new Map<string, { place: Place; sessions: SessionRecord[]; total: number; lastActiveAt: number }>();
    let unsorted = 0;
    const paths = new Map<string, Set<string>>();
    const split = new Set<string>(); // folders of repositories that have copies in more than one space
    const ownBranch = (path: string): boolean => [...split].some((s) => path === s || path.startsWith(`${s}/`));
    const remember = (id: string, path: string): void => { paths.set(id, new Set([...(paths.get(id) ?? []), path])); };
    for (const project of projects) {
      const place = await this.#place(rules, project.cwd, split);
      if (place === 'hidden') continue;
      if (!place) { unsorted++; continue; }
      if (place.spaceId !== spaceId) continue;
      const room = rooms.get(place.departmentId) ?? { place, sessions: [], total: 0, lastActiveAt: 0 };
      rooms.set(place.departmentId, {
        ...room, total: room.total + project.sessionCount, lastActiveAt: Math.max(room.lastActiveAt, project.lastActiveAt),
      });
    }
    // Projects no agent has worked in yet still get an office. Extra working copies join their main one.
    for (const folder of folders) {
      const place = await this.#place(rules, folder.path, split);
      if (!place || place === 'hidden' || place.spaceId !== spaceId) continue;
      remember(place.departmentId, split.has(folder.path) ? folder.path : folder.repo);
      const room = rooms.get(place.departmentId) ?? { place, sessions: [], total: 0, lastActiveAt: 0 };
      rooms.set(place.departmentId, { ...room, lastActiveAt: Math.max(room.lastActiveAt, folder.lastActiveAt) });
    }
    for (const session of sessions) {
      const place = await this.#place(rules, session.cwd, split);
      if (place && place !== 'hidden' && place.spaceId === spaceId) rooms.get(place.departmentId)?.sessions.push(session);
    }
    const built = await Promise.all([...rooms.values()].map((room) => this.#department(room, now)));
    if (rules !== this.#rules) return this.snapshot(spaceId, now); // the choices changed meanwhile
    this.#paths.set(spaceId, new Map([...rooms.keys()].map((id) => [id, [...(paths.get(id) ?? [])].map((path) => ({ path, ownBranch: ownBranch(path) }))])));
    this.#targets.set(spaceId, new Map(built.flatMap((b) => [...b.targets].map(([id, t]) => [id, { ...t, ownBranch: ownBranch(t.cwd) }]))));
    this.#names.save();
    return {
      space: space.id,
      spaceName: space.name,
      departments: built.flatMap((b) => b.departments).sort((a, b) => b.lastActiveAt - a.lastActiveAt),
      handovers: built.flatMap((b) => b.handovers).sort((a, b) => b.at - a.at).slice(0, HANDOVERS_KEPT),
      parcels: built.flatMap((b) => b.parcels).sort((a, b) => b.at - a.at),
      machine: { load: Math.round(loadavg()[0]! * 10) / 10, cores: cpus().length },
      unsorted,
    };
  }

  async #department(
    room: { place: Place; sessions: SessionRecord[]; total: number; lastActiveAt: number }, now: number,
  ): Promise<Built> {
    const { place } = room;
    const folded = foldRepeats(room.sessions);
    const shown = folded.slice(0, this.#rules.config.peoplePerDepartment);
    const labels = this.#labels.of(place.spaceId);
    const own = entry(labels.projects, place.departmentId);
    const folderName = clean(place.name, LONGEST_PROJECT);
    const taken = new Set([...Object.values(this.#rules.config.people).map((p) => p.name), ...Object.values(labels.people)]);
    const agents: Agent[] = [];
    const handovers: Handover[] = [];
    const parcels: Parcel[] = [];
    const targets = new Map<string, AskTarget>();
    for (const { session, repeats, ids } of shown) {
      const lead = await this.#lead(session, repeats, ids, labels, taken, now);
      const desks = await this.#team(session, lead, labels, taken, now);
      const needs = this.#needs(session.id, session.lastActiveAt);
      const state = needs ? 'needs_you' : leadState(session, desks.map((d) => d.agent), now);
      const helpers = desks.filter((d) => d.agent.assignedBy === lead.id && d.agent.state !== 'finished' && stays(d, now)).length;
      const level: Level = desks.some((d) => d.agent.rank === 'member') || desks.length >= TEAM_OF_BOTS ? 'manager' : 'staff';
      const finalLead: Agent = { ...lead, level, state, helpers, doing: needs ? NEEDS[needs] : sayLead(session, state, helpers), activity: state === 'working' ? lead.activity : '' };
      const everyone = [finalLead, ...desks.map((d) => d.agent)];
      const byId = new Map(everyone.map((a) => [a.id, a]));
      handovers.push(...handoversOf(desks, byId, place.departmentId, now));
      const visible = [finalLead, ...desks.filter((d) => stays(d, now)).map((d) => d.agent)];
      agents.push(...visible);
      if (state === 'finished' || (state === 'quiet' && !session.isUnsure)) {
        parcels.push({
          agentId: finalLead.id, departmentId: place.departmentId, from: finalLead.name, title: titleOf(session) || 'A job without a name', says: clean(session.summary, 400),
          at: session.lastActiveAt, helpers: desks.length, filed: this.#filed(place.spaceId, finalLead.id, session.lastActiveAt), ...toolOf(session),
        });
      }
      for (const agent of visible) {
        targets.set(agent.id, {
          sessionId: session.id, cwd: session.cwd, model: session.model, agent, leadName: finalLead.name,
          helperTask: agent.id === finalLead.id ? null : agent.doing, space: place.spaceId, ownBranch: false, otherRuns: agent.id === finalLead.id ? ids.filter((id) => id !== finalLead.id) : [],
        });
      }
    }
    const department: Department = {
      id: place.departmentId, name: clean(own?.name, LONGEST_PROJECT) || folderName, folderName, group: clean(own?.group, LONGEST_PROJECT), kind: place.kind, agents,
      resting: Math.max(0, room.total - shown.reduce((n, s) => n + s.repeats, 0)),
      lastActiveAt: Math.max(room.lastActiveAt, ...agents.map((a) => a.lastActiveAt)),
    };
    return { departments: [department], handovers, parcels, targets };
  }

  async #lead(session: SessionRecord, repeats: number, ids: readonly string[], labels: Labels, taken: Set<string>, now: number): Promise<Agent> {
    // A job that runs again keeps the name you gave to an earlier run.
    const given = ids.map((id) => entry(labels.people, id)).find(Boolean);
    const { name, role } = this.#identity(session.id, 'person', taken, given);
    return {
      id: session.id, name, rank: 'lead', level: 'staff', model: modelName(session.model), role: role ?? 'Lead', state: 'quiet', doing: '',
      activity: now - session.lastActiveAt < STILL_WORKING_WITHIN ? activityName(session.lastTool) : '',
      assignedBy: null, startedAt: session.startedAt, lastActiveAt: session.lastActiveAt, helpers: 0,
      reach: session.tool ? 'none' : 'copy', ...toolOf(session), memoryTokens: session.memoryTokens, repeats,
    };
  }

  async #team(session: SessionRecord, lead: Agent, labels: Labels, taken: Set<string>, now: number): Promise<Desk[]> {
    const rows = await this.#source.subagents(session);
    const known = new Set(rows.map((r) => r.id));
    const parentOf = (r: SubagentRecord): string => (r.parentId && known.has(r.parentId) ? r.parentId : lead.id);
    const children = groupBy(rows, parentOf);
    const isEnded = (r: SubagentRecord, above: readonly string[]): boolean => r.finished || (!session.tool && session.live === null)
      || (!session.tool && now - r.lastActiveAt > LOST_AFTER
        && !(children.get(r.id) ?? []).some((c) => !above.includes(c.id) && !isEnded(c, [...above, r.id])));
    const ended = (r: SubagentRecord): boolean => isEnded(r, []);
    /** Other tools do not say when a helper ended. One that has been silent for long, with its whole team, keeps nobody waiting. */
    const isLost = (r: SubagentRecord, above: readonly string[] = []): boolean => session.tool !== undefined && now - r.lastActiveAt > LOST_AFTER
      && (children.get(r.id) ?? []).every((c) => above.includes(c.id) || isLost(c, [...above, r.id]));
    // Newest first, so people who are still in the room pick their names before those who left.
    const ordered = rows.toSorted((a, b) => b.lastActiveAt - a.lastActiveAt);
    return Promise.all(ordered.map(async (r): Promise<Desk> => {
      const kids = (children.get(r.id) ?? []).filter((c) => !ended(c) && !isLost(c));
      const rank = this.#rank(r, children.has(r.id));
      const { name, role } = this.#identity(r.id, rank === 'helper' ? 'robot' : 'person', taken, entry(labels.people, r.id));
      const state = subagentState(r, ended(r), kids.length > 0, now);
      const told = await this.#ownWords(r.id);
      return {
        endedAt: ended(r) ? r.finishedAt ?? r.lastActiveAt : null,
        // Other tools do not always say that a helper is done. After a while without a sign it just goes home.
        leftAt: ended(r) ? r.finishedAt ?? r.lastActiveAt : session.tool ? r.lastActiveAt : null,
        agent: {
          id: r.id, name, rank, level: rank === 'helper' ? 'bot' : children.has(r.id) ? 'team_lead' : 'staff', model: modelName(r.model), role: role ?? roleName(r.agentType), state,
          doing: told || clean(r.description) || 'Helping out',
          activity: state === 'working' ? activityName(r.lastTool) : '',
          assignedBy: parentOf(r), startedAt: r.startedAt, lastActiveAt: r.lastActiveAt, helpers: kids.length,
          reach: session.tool ? 'none' : 'via_lead', ...toolOf(session), memoryTokens: session.memoryTokens, repeats: 1,
        },
      };
    }));
  }

  #rank(row: SubagentRecord, hasHelpers: boolean): Rank {
    const named = row.id in this.#rules.config.people || this.#rules.config.memberRoles.includes(row.agentType ?? '');
    return named || hasHelpers ? 'member' : 'helper';
  }

  #identity(id: string, kind: 'person' | 'robot', taken: Set<string>, given = ''): { name: string; role?: string } {
    const fixed = this.#rules.config.people[id];
    const own = clean(given, LONGEST_PERSON);
    if (fixed) return { name: own || clean(fixed.name, LONGEST_PERSON), role: fixed.role ? clean(fixed.role, 60) : undefined };
    if (own) return { name: own };
    const name = this.#names.nameFor(id, kind, taken);
    taken.add(name);
    return { name };
  }

  /** An agent may describe its own work in a status folder, as <agent id>.txt or <name>.txt. That beats any guess. */
  async #ownWords(id: string): Promise<string> {
    const name = entry(this.#rules.config.people, id)?.name.toLowerCase(); // never a name typed in the app
    // Ids come from the records of other tools, and one could be a path.
    const files = [id, name].flatMap((n) => (n && basename(n) === n ? [`${n}.txt`] : []));
    for (const path of this.#rules.config.statusFolders.flatMap((folder) => files.map((f) => join(expand(folder), f)))) {
      const info = await lstat(path).catch(() => null); // lstat: a link could point at a private file
      if (info?.isFile() && info.uid === process.getuid?.() && info.size < 4096) return clean(await readFile(path, 'utf8').catch(() => ''), 220);
    }
    return '';
  }
}

/** Map.groupBy needs Node 21. */
function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return groups;
}

/** A scheduled task leaves one session per run. Show the latest and count the rest. */
export function foldRepeats(sessions: readonly SessionRecord[]): { session: SessionRecord; repeats: number; ids: string[] }[] {
  const newest = sessions.toSorted((a, b) => Number(b.live !== null) - Number(a.live !== null) || b.lastActiveAt - a.lastActiveAt);
  const groups = groupBy(newest, (s) => (UNTITLED.test(s.title.trim()) ? s.id : `${s.tool ?? ''}\n${s.title}`));
  return [...groups.values()].map((group) => ({ session: group[0]!, repeats: group.length, ids: group.map((s) => s.id) }));
}

export function subagentState(row: SubagentRecord, ended: boolean, hasHelpers: boolean, now: number): State {
  if (ended) return 'finished';
  const idle = now - row.lastActiveAt;
  if (idle < WORKING_WITHIN) return 'working';
  if (hasHelpers) return 'waiting_helper';
  return idle < STILL_WORKING_WITHIN ? 'working' : 'quiet';
}

export function leadState(session: SessionRecord, team: readonly Agent[], now: number): State {
  const idle = now - session.lastActiveAt;
  const teamBusy = team.some((a) => a.state === 'working' || a.state === 'waiting_helper');
  if (session.live === null) {
    if (session.needsAnswer && idle < 24 * HOUR) return 'needs_you';
    return session.tool && teamBusy ? 'waiting_helper' : session.isUnsure ? 'quiet' : 'finished';
  }
  if (session.live === 'busy') return teamBusy && idle >= WORKING_WITHIN ? 'waiting_helper' : 'working';
  if (teamBusy) return 'waiting_helper';
  return session.needsAnswer ? 'needs_you' : 'quiet';
}

const toolOf = ({ tool }: SessionRecord): { tool?: string } => (tool ? { tool: toolName(tool) } : {});
const titleOf = (session: SessionRecord): string => (UNTITLED.test(session.title.trim()) ? '' : clean(session.title, 110));

function sayLead(session: SessionRecord, state: State, helpers: number): string {
  const title = titleOf(session);
  const summary = clean(session.summary);
  if (state === 'waiting_helper') return `${title || 'Leading the team'}, with ${helpers || 'the'} ${helpers === 1 ? 'helper' : 'helpers'} on it.`;
  if (state === 'working') return title || 'Working on something new';
  return summary || title || 'Nothing on the desk right now';
}

function stays(desk: Desk, now: number): boolean {
  if (desk.leftAt === null) return true;
  return now - desk.leftAt < (desk.agent.rank === 'helper' ? HELPER_LEAVES_AFTER : MEMBER_LEAVES_AFTER);
}

function handoversOf(desks: readonly Desk[], byId: ReadonlyMap<string, Agent>, departmentId: string, now: number): Handover[] {
  return desks.flatMap(({ agent, endedAt }) => {
    const boss = agent.assignedBy ? byId.get(agent.assignedBy) : undefined;
    if (!boss) return [];
    const me = { id: agent.id, name: agent.name };
    const them = { id: boss.id, name: boss.name };
    const base = { departmentId, task: agent.doing };
    const all: Handover[] = [{ ...base, id: `${agent.id}:assigned`, kind: 'assigned', from: them, to: me, at: agent.startedAt }];
    if (endedAt !== null) all.push({ ...base, id: `${agent.id}:reported`, kind: 'reported', from: me, to: them, at: endedAt });
    return all.filter((h) => now - h.at < 24 * HOUR);
  });
}
