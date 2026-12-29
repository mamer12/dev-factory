import { create } from 'zustand';
import type { Food } from './foods.ts';
import type { Agent, AskEvent, Department, Filed, Handover, Parcel, Setup, Snapshot, SpaceInfo, World } from '../../shared/types.ts';
import { type Style, STYLES } from './town/looks.ts';
import type { TimeChoice } from './town/hours.ts';
import { type Me, readMe } from './town/me.ts';
import { carryOver, save, saved } from './saved.ts';

interface Facts { snapshot: Snapshot; spaces: readonly { id: string; name: string }[] }
/** Rooms that belong to the whole space, not to one project. */
export type Place = 'reception' | 'mail' | 'deliveries' | 'office' | 'ideas' | 'chats' | 'routines';
export type Focus = { level: 'building' } | { level: 'place'; id: Place } | { level: 'department'; id: string } | { level: 'person'; id: string; departmentId: string };
export type View = World['view'];
/** street = every project has its own building, towers = one building per space with a project on each floor. */
export type Layout = 'street' | 'towers';
/** What stands in front of a visitor on foot. */
export type Near = { kind: 'person'; id: string; departmentId: string; name: string } | { kind: 'place'; id: Place } | { kind: 'board'; id: string } | { kind: 'lift' } | { kind: 'thing'; id: string; label: string; /** You sit on it. */ isRiding?: true } | { kind: 'folk'; id: string; who: string } | null;
export interface LiftStop { floor: number; name: string }
export type Quality = 'auto' | 'full' | 'light';
export interface Line { from: 'you' | 'them'; who: string; text: string; note?: string; bad?: boolean }

interface Store {
  spaces: SpaceInfo[]; token: string; space: string;
  /** What the person told us. null until the server has answered. */ setup: Setup | null; settingUp: boolean;
  /** The city as it would become, while someone is still answering. Only names, no people. */ preview: Pick<Facts, 'snapshot' | 'spaces'> | null;
  snapshot: Snapshot | null; trouble: string; /** Kept apart, because live updates clear the other one. */ parcelTrouble: string;
  focus: Focus; paused: boolean; quality: Quality; light: boolean; list: boolean;
  /** The project whose whiteboard you are reading. */ board: string | null;
  /** How often finished work was accepted since the page opened. */ parties: number;
  /** The search box is open. */ finding: boolean; /** A project chosen in the search box, shown even when it has been quiet for long. */ picked: string | null;
  view: View; layout: Layout; style: Style; time: TimeChoice; /** Your own character. */ me: Me; /** You are changing it right now. */ dressing: boolean; /** The slow tour through the calm town is running. */ filming: boolean; /** You have found out how to walk. */ hasWalked: boolean; mood: World['mood']; near: Near; /** Buttons in the lift, while its doors are open. */ lift: { here: number; stops: LiftStop[] } | null; /** The floor chosen in the lift. */ ride: { floor: number; n: number } | null;
  /** Someone from town you are talking to, and how far you got. */ talk: { id: string; turn: number } | null;
  /** Something to eat, just handed to you. */ meal: { food: Food; n: number } | null;
  replay: { handover: Handover; n: number } | null;
  talks: Record<string, Line[]>; asking: string | null;
  set: (part: Partial<Store>) => void;
  back: () => void;
}

export { save, saved };
carryOver();

const oneOf = <V extends string>(all: readonly V[], value: string | null): V | null => all.find((v) => v === value) ?? null;

export const prefersStill = matchMedia('(prefers-reduced-motion: reduce)');

export const useStore = create<Store>((set, get) => ({
  spaces: [], token: '', space: '', setup: null, settingUp: false, preview: null, snapshot: null, trouble: '', parcelTrouble: '',
  focus: { level: 'building' }, paused: prefersStill.matches, quality: (saved('quality') as Quality | null) ?? 'auto', light: false,
  view: oneOf(['walk', 'follow', 'above'], saved('camera')) ?? 'walk', layout: saved('layout') === 'street' ? 'street' : 'towers', style: STYLES.find((s) => s.id === saved('style'))?.id ?? 'real', time: oneOf(['clock', 'day', 'evening', 'night'], saved('time')) ?? 'clock', me: readMe(saved('me'), saved('you')), dressing: false, hasWalked: false, mood: saved('mood') === 'playful' ? 'playful' : 'calm',
  near: null, lift: null, ride: null, talk: null, meal: null, filming: false,
  list: saved('view') === 'list', finding: false, parties: 0, board: null, picked: null, replay: null, talks: {}, asking: null,
  set,
  back: () => {
    const { focus } = get();
    set({ focus: focus.level === 'person' ? { level: 'department', id: focus.departmentId } : { level: 'building' } });
  },
}));

/** The slow tour. Whatever is open closes first, so nothing stands in the picture. */
export const startFilm = (): void => useStore.getState().set({ filming: true, list: false, finding: false, dressing: false, lift: null, talk: null, board: null, focus: { level: 'building' } });

/** Changes your character at once and remembers it in this browser. */
export function look(me: Me): void {
  save('me', JSON.stringify(me));
  useStore.getState().set({ me });
}

/** Opens the wardrobe. You have to see yourself for that, so it goes to your character's view. */
export function openWardrobe(): void {
  const { focus, set } = useStore.getState();
  if (saved('view') === 'list') save('view', 'office');
  set({ dressing: true, list: false, lift: null, focus: focus.level === 'department' ? focus : { level: 'building' } });
  chooseWorld({ view: 'follow' });
}

const KEYS = { look: 'style', time: 'time', layout: 'layout', view: 'camera', mood: 'mood' } as const;

/** Changes the city at once and remembers it in this browser. */
export function chooseWorld({ look, time, layout, view, mood }: Partial<World>): void {
  for (const [key, value] of Object.entries({ look, time, layout, view, mood }) as [keyof World, string | undefined][]) if (value) save(KEYS[key], value);
  useStore.getState().set({ ...(look && { style: look }), ...(time && { time }), ...(view && { view }), ...(mood && { mood }), ...(layout && { layout, focus: { level: 'building' as const } }) });
}

/** The saved choices fill in whatever this browser has not chosen for itself. */
function startFrom(world: World): void {
  const missing = (Object.keys(KEYS) as (keyof World)[]).filter((key) => saved(KEYS[key]) === null);
  if (missing.length > 0) chooseWorld(Object.fromEntries(missing.map((key) => [key, world[key]])) as Partial<World>);
}

export function findAgent(snapshot: Snapshot | null, id: string): { agent: Agent; department: Department } | null {
  for (const department of snapshot?.departments ?? []) {
    const agent = department.agents.find((a) => a.id === id);
    if (agent) return { agent, department };
  }
  return null;
}

let stream: EventSource | null = null;

export async function openOffice(): Promise<void> {
  const { set } = useStore.getState();
  try {
    const response = await fetch('/api/spaces');
    if (!response.ok) throw new Error(String(response.status));
    const { spaces, token, setup } = (await response.json()) as { spaces: SpaceInfo[]; token: string; setup: Setup };
    startFrom(setup.world);
    const last = saved('space');
    set({ spaces, token, setup, settingUp: !setup.done });
    const space = spaces.find((s) => s.id === last)?.id ?? spaces[0]!.id;
    if (setup.done) enterSpace(space); else set({ space, trouble: '' }); // agents are only read once the person has gone on
  } catch {
    set({ trouble: 'Dev Factory is not running. Start it with "npm start".' });
    setTimeout(() => void openOffice(), 3000);
  }
}

/** Only one space is ever held in the browser: the old one is dropped before the new one is asked for. */
export function enterSpace(space: string): void {
  const { set } = useStore.getState();
  stream?.close();
  save('space', space);
  set({ space, snapshot: null, focus: { level: 'building' }, dressing: false, trouble: '', parcelTrouble: '', replay: null, talks: {}, picked: null });
  stream = new EventSource(`/api/live?space=${encodeURIComponent(space)}`);
  stream.addEventListener('office', (event) => {
    const snapshot = JSON.parse((event as MessageEvent<string>).data) as Snapshot;
    if (snapshot.space === useStore.getState().space) set({ snapshot, trouble: '' });
  });
  stream.addEventListener('trouble', (event) => set({ trouble: JSON.parse((event as MessageEvent<string>).data) as string }));
  // The token changes when the server restarts, so read it again on every new connection.
  stream.onopen = () => {
    void fetch('/api/spaces').then((r) => r.json()).then(({ token }: { token: string }) => set({ token })).catch(() => {});
  };
  const mine = stream;
  stream.onerror = () => {
    if (mine.readyState === EventSource.CLOSED) setTimeout(() => { if (stream === mine) void openOffice(); }, 3000);
    set({ trouble: 'Live updates stopped. Trying again.' });
  };
}

const PARCELS_AT_ONCE = 200;

/** Puts a tick next to finished work, or takes it off again. Shown at once, and put back if it could not be saved. */
export async function fileParcels(parcels: readonly Parcel[], how: Filed): Promise<void> {
  useStore.getState().set({ parcelTrouble: '' });
  let isSaved = true;
  for (let i = 0; i < parcels.length; i += PARCELS_AT_ONCE) isSaved = (await fileSome(parcels.slice(i, i + PARCELS_AT_ONCE), how)) && isSaved;
  if (isSaved && how === 'kept') useStore.setState((s) => ({ parties: s.parties + 1 }));
}

async function fileSome(parcels: readonly Parcel[], how: Filed): Promise<boolean> {
  const { space, token, set } = useStore.getState();
  const before = new Map(parcels.map((p) => [p.agentId, p.filed]));
  const mark = (filed: (p: Parcel) => Filed): void => {
    const { snapshot } = useStore.getState();
    if (snapshot?.space === space) set({ snapshot: { ...snapshot, parcels: snapshot.parcels.map((p) => (before.has(p.agentId) ? { ...p, filed: filed(p) } : p)) } });
  };
  mark(() => how);
  try {
    const response = await fetch('/api/deliveries', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Office-Token': token },
      body: JSON.stringify({ space, how, parcels: parcels.map(({ agentId, at }) => ({ agentId, at })) }),
    });
    if (!response.ok) throw new Error(((await response.json()) as { error: string }).error);
    return true;
  } catch (error) {
    mark((p) => before.get(p.agentId) ?? null);
    if (useStore.getState().space === space) set({ parcelTrouble: `That was not saved. ${error instanceof Error ? error.message : ''}`.trim() });
    return false;
  }
}

const money = (n: number): string => (n < 0.01 ? 'less than $0.01' : `$${n.toFixed(2)}`);

export async function askAgent(agent: Agent, text: string): Promise<void> {
  const { set } = useStore.getState();
  const { space } = useStore.getState();
  const lines = (change: (before: Line[]) => Line[]): void => {
    const { talks } = useStore.getState();
    if (useStore.getState().space !== space) return; // the answer belongs to the space you left
    set({ talks: { ...talks, [agent.id]: change(talks[agent.id] ?? []) } });
  };
  const last = (change: (line: Line) => Line): void => lines((all) => [...all.slice(0, -1), change(all.at(-1)!)]);
  set({ asking: agent.id });
  lines((all) => [...all, { from: 'you', who: 'You', text }, { from: 'them', who: agent.name, text: '' }]);
  try {
    const response = await fetch('/api/ask', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Office-Token': useStore.getState().token },
      body: JSON.stringify({ space: useStore.getState().space, agentId: agent.id, text }),
    });
    if (!response.ok || !response.body) throw new Error(((await response.json()) as { error: string }).error);
    let rest = '';
    let ended = false;
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream()) as unknown as AsyncIterable<string>) {
      const rows = (rest + chunk).split('\n');
      rest = rows.pop()!;
      for (const row of rows) {
        const event = JSON.parse(row) as AskEvent;
        if (event.type === 'started') last((l) => ({ ...l, who: event.mode === 'via_lead' ? `${event.answeredBy}, the lead` : `${event.answeredBy}'s copy` }));
        if (event.type === 'text') last((l) => ({ ...l, text: l.text + event.text }));
        if (event.type === 'error') { ended = true; last((l) => ({ ...l, text: l.text || event.message, note: l.text ? event.message : undefined, bad: true })); }
        if (event.type === 'done') { ended = true; last((l) => ({ ...l, note: event.costUsd === null ? undefined : `Usage worth about ${money(event.costUsd)}` })); }
      }
    }
    if (!ended) throw new Error('The answer was cut off.');
  } catch (error) {
    last((l) => ({ ...l, text: l.text || (error instanceof Error ? error.message : 'Something went wrong.'), bad: true }));
  } finally {
    set({ asking: null });
  }
}
