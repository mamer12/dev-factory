import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MOST_PACKS, PACKS } from '../../../shared/packs.ts';
import { CHAT_TOOLS, type ChatTool, TOOL_IDS, toolName, type ToolId } from '../../../shared/tools.ts';
import { setUsualTool, usualTool } from '../chats.ts';
import type { Found, FoundProject, FoundTool } from '../../../shared/types.ts';
import { type Draft, grouped, joined, type Place, preview, settled, wings } from '../setup.ts';
import { checkFolder, finish, lookAround } from '../setup-calls.ts';
import { useStore } from '../store.ts';
import { Cities, Looks, Moods, Times } from './Choices.tsx';

const STEPS = ['welcome', 'tools', 'work', 'projects', 'world', 'name'] as const;
type Step = (typeof STEPS)[number];
/** Always worked out from the newest answers, so an answer given while a folder is being checked is not lost. */
type Change = (part: (draft: Draft) => Partial<Draft>) => void;
const LEFT_OUT = 'out';

/** Five questions over the living city. Every one can be skipped, and all of it can be opened again later. */
export function Setup() {
  const { setup, spaces, set } = useStore();
  const [step, setStep] = useState<Step>('welcome');
  const [draft, setDraft] = useState<Draft>(() => ({ callMe: setup?.callMe ?? '', packs: setup?.packs ?? [], tools: setup?.tools ?? [...TOOL_IDS], spaces: spaces.map(({ id, name }) => ({ id, name })), places: new Map() }));
  const [existed] = useState(draft.spaces);
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, [step]);

  useEffect(() => { set({ preview: preview(found?.projects ?? [], draft) }); }, [found, draft, set]);
  useEffect(() => () => set({ preview: null }), [set]);

  const change: Change = (part) => setDraft((now) => ({ ...now, ...part(now) }));
  const at = STEPS.indexOf(step);
  const go = (by: 1 | -1): void => { setTrouble(''); setStep(STEPS[at + by]!); };
  const attempt = async (work: () => Promise<void>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setTrouble('');
    try { await work(); } catch (error) { setTrouble(error instanceof Error ? error.message : 'Something went wrong. Try again.'); } finally { setBusy(false); }
  };
  const look = (): Promise<void> => attempt(async () => { const fresh = await lookAround(); setFound((now) => joined(now, fresh)); setStep('tools'); });
  const done = (): Promise<void> => attempt(() => finish(draft, found?.projects ?? []));
  const add = async (path: string): Promise<void> => {
    const project = await checkFolder(path);
    setFound((now) => ({ tools: now?.tools ?? [], projects: [project, ...(now?.projects ?? []).filter((p) => p.path !== project.path)] }));
    change(({ spaces: into, places }) => (into.length === 1 ? { places: new Map([...places, [project.path, into[0]!.id]]) } : {}));
  };

  return (
    <section className="setup" aria-labelledby="setup-title">
      {step !== 'welcome' && <ol className="steps" aria-label={`Question ${at} of ${STEPS.length - 1}`}>{STEPS.slice(1).map((s, i) => <li key={s} data-on={i < at || undefined} />)}</ol>}
      <div className="page" key={step}>
        {step === 'welcome' && (
          <>
            <h1 id="setup-title" ref={title} tabIndex={-1}>Welcome to your factory</h1>
            <p>Your AI agents work in this city. You can walk in, ask how it is going, and see who needs you.</p>
            <p>To show who is doing what, this app reads folder names, dates and your agents’ own activity logs. It never opens your project files, and nothing leaves this computer.</p>
            <p>May I look for your AI tools and projects now?</p>
          </>
        )}
        {step === 'tools' && <Tools heading={<h1 id="setup-title" ref={title} tabIndex={-1}>Which AI tools do you use?</h1>} found={found?.tools ?? null} chosen={draft.tools} choose={(tools) => change(() => ({ tools }))} />}
        {step === 'work' && <Work heading={<h1 id="setup-title" ref={title} tabIndex={-1}>What do you do?</h1>} chosen={draft.packs} choose={(packs) => change(() => ({ packs }))} />}
        {step === 'projects' && <Projects heading={<h1 id="setup-title" ref={title} tabIndex={-1}>{found?.projects.length ? 'Here is what I found' : 'Your projects'}</h1>} found={found} draft={draft} existed={existed} change={change} add={add} />}
        {step === 'world' && (
          <>
            <h1 id="setup-title" ref={title} tabIndex={-1}>Your city</h1>
            <Looks at="setup" /><Times at="setup" /><Cities at="setup" /><Moods at="setup" />
          </>
        )}
        {step === 'name' && (
          <>
            <h1 id="setup-title" ref={title} tabIndex={-1}>What should we call you?</h1>
            <input className="field" type="text" aria-labelledby="setup-title" placeholder="Your name" value={draft.callMe} maxLength={30} autoComplete="given-name" dir="auto" onChange={(e) => { const callMe = e.target.value; change(() => ({ callMe })); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void done(); }} />
            <p className="small">You can change all of this later under View.</p>
          </>
        )}
      </div>
      {trouble && <p className="wrong" role="alert">{trouble}</p>}
      <footer>
        {step === 'welcome' ? (
          <>
            <button type="button" className="main" aria-disabled={busy} onClick={() => void look()}><span role="status">{busy ? 'Looking…' : 'Yes, look'}</span></button>
            <button type="button" aria-disabled={busy} onClick={() => { if (!busy) go(1); }}>I will add folders myself</button>
            <button type="button" className="quiet" aria-disabled={busy} onClick={() => (setup?.done ? set({ settingUp: false }) : void done())}>{setup?.done ? 'Close' : 'Just show me around'}</button>
          </>
        ) : (
          <>
            <button type="button" className="main" aria-disabled={busy} onClick={() => (step === 'name' ? void done() : go(1))}>{step === 'name' ? 'Open the doors' : 'Next'}</button>
            <button type="button" className="quiet" aria-disabled={busy} onClick={() => { if (!busy) go(-1); }}>Back</button>
          </>
        )}
      </footer>
    </section>
  );
}

/** Off means its records are not read at all. */
function Tools({ heading, found, chosen, choose }: { heading: ReactNode; found: readonly FoundTool[] | null; chosen: readonly ToolId[]; choose: (tools: ToolId[]) => void }) {
  const [usual, setUsual] = useState<ChatTool>(usualTool);
  const ready = TOOL_IDS.filter((id) => found === null || found.some((t) => t.id === id && t.shown));
  const old = found?.filter((t) => t.needsNode).map((t) => t.name) ?? [];
  const later = found?.filter((t) => !t.shown && !t.needsNode).map((t) => t.name) ?? [];
  return (
    <>
      {heading}
      <p>Agents of the tools you choose work in your city. The others are not read.</p>
      <div className="packs" role="group" aria-label="AI tools">
        {ready.map((id) => <button key={id} type="button" aria-pressed={chosen.includes(id)} onClick={() => choose(TOOL_IDS.filter((t) => (t === id ? !chosen.includes(t) : chosen.includes(t))))}>{toolName(id)}</button>)}
        {ready.length === 0 && <p className="small">None of the tools this app can show were found.</p>}
      </div>
      {old.length > 0 && <p className="small">{old.join(' and ')} can be shown once Dev Factory runs on Node 22.13 or newer.</p>}
      {later.length > 0 && <p className="small">Also on this computer, but not supported yet: {later.join(', ')}.</p>}
      {ready.includes('opencode') && chosen.includes('opencode') && (
        <>
          <p>New chats start with</p>
          <div className="works-with" role="group" aria-label="New chats start with">{CHAT_TOOLS.map((t) => <button key={t} type="button" aria-pressed={usual === t} onClick={() => { setUsual(t); setUsualTool(t); }}>{toolName(t)}</button>)}</div>
          <p className="small">With OpenCode you choose the company and the model for each chat, and say each time that it may read the project.</p>
        </>
      )}
      <p className="small">Routines and ideas always run on Claude Code. Agents in Codex can be watched here, and you talk to them in Codex.</p>
    </>
  );
}

function Work({ heading, chosen, choose }: { heading: ReactNode; chosen: readonly string[]; choose: (ids: string[]) => void }) {
  const [typed, setTyped] = useState('');
  const word = typed.trim().toLowerCase();
  const shown = PACKS.filter((p) => !word || [p.name, ...p.team, ...p.project].some((t) => t.toLowerCase().includes(word)));
  const full = chosen.length >= MOST_PACKS;
  const picked = PACKS.filter((p) => chosen.includes(p.id));
  return (
    <>
      {heading}
      <p>Choose up to {MOST_PACKS}.</p>
      <input className="field" type="search" aria-label="Search professions" placeholder="Search" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="packs" role="group" aria-label="Professions">
        {shown.map((p) => {
          const on = chosen.includes(p.id);
          return <button key={p.id} type="button" aria-pressed={on} disabled={full && !on} onClick={() => choose(on ? chosen.filter((id) => id !== p.id) : [...chosen, p.id])}>{p.name}</button>;
        })}
        {shown.length === 0 && <p className="small">Nothing by that name. “A bit of everything” fits every job.</p>}
      </div>
      {picked.length > 0 && <p className="small" role="status">Useful to have on the team: {[...new Set(picked.flatMap((p) => p.team))].join(', ')}. You can add them in Chats, under New chat, with one press.</p>}
    </>
  );
}

function Projects({ heading, found, draft, existed, change, add }: { heading: ReactNode; found: Found | null; draft: Draft; existed: Draft['spaces']; change: Change; add: (path: string) => Promise<void> }) {
  const projects = found?.projects ?? [];
  const two = draft.spaces.length > 1;
  const put = (list: readonly FoundProject[], to: Place): void => change(({ places }) => ({ places: new Map([...places, ...list.map((p) => [p.path, to] as const)]) }));
  const open = projects.filter((p) => settled(p, draft) === undefined).length;
  return (
    <>
      {heading}
      <div className="switch wide" role="group" aria-label="Spaces">
        <button type="button" aria-pressed={!two} onClick={() => change(({ spaces }) => ({ spaces: wings(1, spaces, existed) }))}>One space</button>
        <button type="button" aria-pressed={two} onClick={() => change(({ spaces }) => ({ spaces: wings(2, spaces, existed) }))}>Kept apart</button>
      </div>
      <div className="wings">
        {draft.spaces.map((s, i) => <input key={s.id} className="field" type="text" aria-label={`Name of space ${i + 1}`} value={s.name} maxLength={30} dir="auto" onChange={(e) => { const name = e.target.value; change(({ spaces }) => ({ spaces: spaces.map((x) => (x.id === s.id ? { ...x, name } : x)) })); }} />)}
      </div>
      {grouped(projects).map(({ group, projects: list }) => (
        <Group key={group} name={group} count={list.length} all={<Where label={`everything in ${group}`} spaces={draft.spaces} at={same(list.map((p) => settled(p, draft)))} put={(to) => put(list, to)} />}>
          {list.map((p) => <li key={p.path}><span dir="auto">{p.name}</span><Where label={p.name} spaces={draft.spaces} at={settled(p, draft)} put={(to) => put([p], to)} /></li>)}
        </Group>
      ))}
      {two && open > 0 && <p className="small" role="status">{open} {open === 1 ? 'project has' : 'projects have'} no place yet and will stay hidden.</p>}
      <AddFolder add={add} />
    </>
  );
}

/** A folder full of projects: one answer for all of them, or open it and decide one by one. */
function Group({ name, count, all, children }: { name: string; count: number; all: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const parts = name.split(' / ');
  return (
    <div className="group">
      <div>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><b title={name}>{parts.at(-1)}{parts.length > 1 && <small>{parts.slice(0, -1).join(' / ')}</small>}</b><span>{count}</span></button>
        {all}
      </div>
      {open && <ul>{children}</ul>}
    </div>
  );
}

/** The one answer they share, or 'mixed'. */
const same = (all: readonly Place[]): Place | 'mixed' => (all.every((p) => p === all[0]) ? all[0] : 'mixed');

function Where({ label, spaces, at, put }: { label: string; spaces: Draft['spaces']; at: Place | 'mixed'; put: (to: Place) => void }) {
  return (
    <select aria-label={`Where ${label} goes`} data-open={at === undefined || undefined} value={at === null ? LEFT_OUT : at ?? ''} onChange={(e) => put(e.target.value === LEFT_OUT ? null : e.target.value)}>
      {at === undefined && <option value="" disabled>Choose…</option>}
      {at === 'mixed' && <option value="mixed" disabled>Mixed</option>}
      {spaces.map((s) => <option key={s.id} value={s.id}>{s.name || 'Unnamed'}</option>)}
      <option value={LEFT_OUT}>Leave out</option>
    </select>
  );
}

function AddFolder({ add }: { add: (path: string) => Promise<void> }) {
  const [path, setPath] = useState('');
  const [wrong, setWrong] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (): Promise<void> => {
    if (!path.trim() || busy) return;
    setBusy(true);
    try { await add(path); setPath(''); setWrong(''); } catch (error) { setWrong(error instanceof Error ? error.message : 'That did not work.'); } finally { setBusy(false); }
  };
  return (
    <form className="add" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <input className="field" type="text" aria-label="Add a folder" placeholder="~/Documents/My project" value={path} spellCheck={false} onChange={(e) => setPath(e.target.value)} />
      <button type="submit" aria-disabled={busy}>Add folder</button>
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
    </form>
  );
}
