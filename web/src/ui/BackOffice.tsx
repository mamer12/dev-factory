import { useEffect, useState } from 'react';
import type { Cabinet, Card, Drawer, DrawerId } from '../../../shared/types.ts';
import { useStore } from '../store.ts';
import { useFocusTrip } from './focus.ts';

const DRAWERS: Readonly<Record<DrawerId, readonly [title: string, what: string]>> = {
  instructions: ['Instructions', 'What every agent reads first'],
  memory: ['Memory', 'What was learned and kept for later'],
  skills: ['Skills', 'Know-how an agent opens when it needs it'],
  agents: ['Team members', 'Specialists that can be given work'],
  commands: ['Commands', 'Shortcuts you type with a slash'],
  schedules: ['Schedules', 'Jobs that start by themselves'],
  plugins: ['Plugins', 'Bundles of skills, agents and commands'],
  connectors: ['Connectors', 'Links to other apps'],
  hooks: ['Automatic steps', 'Things that run before or after an action'],
  permissions: ['Permissions', 'What agents may do without you'],
};

const matching = (cards: readonly Card[], word: string): Card[] => cards.filter((c) => !word || `${c.name} ${c.about}`.toLowerCase().includes(word));

function useCabinet(shown: boolean): { cabinet: Cabinet | null; failed: boolean } {
  const { space } = useStore();
  const [kept, setKept] = useState<{ space: string; cabinet: Cabinet | null } | null>(null);
  useEffect(() => {
    if (!shown) return;
    const stop = new AbortController();
    fetch(`/api/cabinet?${new URLSearchParams({ space })}`, { signal: stop.signal })
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); setKept({ space, cabinet: (await r.json()) as Cabinet }); })
      .catch((error: unknown) => { if (stop.signal.aborted) return; console.warn('[cabinet]', error); setKept({ space, cabinet: null }); });
    return () => stop.abort();
  }, [shown, space]);
  const mine = kept?.space === space ? kept : null;
  return { cabinet: mine?.cabinet ?? null, failed: mine !== null && mine.cabinet === null };
}

/** How your AI tool is set up. It only shows: nothing can be changed or broken here. */
export function BackOffice() {
  const { focus, snapshot, back, set } = useStore();
  const here = focus.level === 'place' && focus.id === 'office';
  const heading = useFocusTrip(here ? 'office' : null);
  const { cabinet, failed } = useCabinet(here);
  const [typed, setTyped] = useState('');
  if (!here) return null;
  const word = typed.trim().toLowerCase();
  const isFound = (d: Drawer): boolean => matching(d.cards, word).length > 0;
  const everywhere = cabinet?.everywhere.filter(isFound) ?? [];
  const projects = cabinet?.projects.map((p) => ({ ...p, drawers: p.drawers.filter(isFound) })).filter((p) => p.drawers.length > 0) ?? [];
  return (
    <main className="list office">
      <div className="top"><h1 ref={heading} tabIndex={-1}>Back office</h1><button type="button" className="plain" onClick={back}>Close</button></div>
      <p className="lead">How {cabinet?.tool ?? 'your AI tool'} is set up on this computer. You can look around, nothing changes here.</p>
      <input className="field" type="search" aria-label="Search the back office" placeholder="Search skills, team members, commands" value={typed} onChange={(e) => setTyped(e.target.value)} />
      {failed && <p className="wrong" role="alert">The settings could not be read. Close this page and try again.</p>}
      {!cabinet && !failed && <p className="lead" role="status">Opening the drawers…</p>}
      {everywhere.length > 0 && <section><h2>In every space and project</h2><div className="drawers">{everywhere.map((d) => <Pull key={d.id} drawer={d} word={word} />)}</div></section>}
      {projects.map((p) => <section key={p.id}><h2>Only in {p.name}</h2><div className="drawers">{p.drawers.map((d) => <Pull key={d.id} drawer={d} word={word} />)}</div></section>)}
      {cabinet && word && !everywhere.length && !projects.length && <p className="lead" role="status">Nothing by that name{snapshot ? ` in ${snapshot.spaceName}` : ''}.</p>}
      <p className="foot"><button type="button" className="plain" onClick={() => set({ settingUp: true, list: false, focus: { level: 'building' } })}>Set up the city again</button><a href="https://skills.sh" target="_blank" rel="noreferrer">Find new skills on skills.sh</a></p>
    </main>
  );
}

function Pull({ drawer, word }: { drawer: Drawer; word: string }) {
  const [isOpen, setOpen] = useState(false);
  const [title, what] = DRAWERS[drawer.id];
  const cards = matching(drawer.cards, word);
  const open = isOpen || word !== '';
  return (
    <div className="drawer" data-open={open || undefined}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!isOpen)}><b>{title}</b><i>{word ? cards.length : drawer.total}</i><span>{what}</span></button>
      {open && <ul>{cards.map((c, i) => <li key={`${c.name}${i}`}><b dir="auto">{c.name}</b>{c.about && <span dir="auto">{c.about}</span>}</li>)}</ul>}
    </div>
  );
}
