import { useEffect, useRef, useState } from 'react';
import type { Agent, Department } from '../../../shared/types.ts';
import { giveName } from '../names.ts';
import { useStore } from '../store.ts';

const Pencil = () => <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><path d="M4 16l.8-3.500L13 4.300a1.700 1.700 0 0 1 2.500 2.400L7.400 15z" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" /></svg>;

function useEditing(): { open: boolean; busy: boolean; trouble: string; opener: React.RefObject<HTMLButtonElement | null>; start: () => void; stop: () => void; save: (work: () => Promise<void>) => void } {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState('');
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => { if (wasOpen.current && !open) opener.current?.focus(); wasOpen.current = open; }, [open]);
  const save = (work: () => Promise<void>): void => {
    if (busy) return;
    setBusy(true);
    setTrouble('');
    work().then(() => setOpen(false), (error: unknown) => setTrouble(error instanceof Error ? error.message : 'That could not be saved.')).finally(() => setBusy(false));
  };
  return { open, busy, trouble, opener, start: () => { setTrouble(''); setOpen(true); }, stop: () => setOpen(false), save };
}

/** Escape only closes the form, not the room around it. */
const closeOnEscape = (stop: () => void) => (e: React.KeyboardEvent): void => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); stop(); } };

export function ProjectNaming({ department: d, quiet }: { department: Department; quiet?: boolean }) {
  const { snapshot } = useStore();
  const { open, busy, trouble, opener, start, stop, save } = useEditing();
  const [name, setName] = useState('');
  const [group, setGroup] = useState('');
  const begin = (): void => { setName(d.name === d.folderName ? '' : d.name); setGroup(d.group); start(); };
  if (!open) return <button ref={opener} type="button" className="rename" onClick={begin} aria-label={`Name and group of ${d.name}`}><Pencil />{!quiet && 'Name and group'}</button>;
  const groups = [...new Set((snapshot?.departments ?? []).map((x) => x.group).filter(Boolean))];
  return (
    <form className="naming" onKeyDown={closeOnEscape(stop)} onSubmit={(e) => { e.preventDefault(); save(() => giveName({ what: 'project', id: d.id, name: name.trim(), group: group.trim() })); }}>
      <label>Name<input className="field" type="text" autoFocus value={name} placeholder={d.folderName} maxLength={40} dir="auto" onChange={(e) => setName(e.target.value)} /></label>
      <label>Group<input className="field" type="text" value={group} placeholder="No group" maxLength={40} dir="auto" list={`groups-${d.id}`} onChange={(e) => setGroup(e.target.value)} /></label>
      <datalist id={`groups-${d.id}`}>{groups.map((g) => <option key={g} value={g} />)}</datalist>
      <p className="small">Projects of one group stand next to each other. The folder keeps its name.</p>
      {trouble && <p className="wrong" role="alert">{trouble}</p>}
      <div className="actions"><button type="submit" className="main" aria-disabled={busy}>Save</button><button type="button" onClick={stop}>Cancel</button></div>
    </form>
  );
}

export function PersonNaming({ agent }: { agent: Agent }) {
  const { open, busy, trouble, opener, start, stop, save } = useEditing();
  const [name, setName] = useState('');
  if (!open) return <button ref={opener} type="button" className="rename" onClick={() => { setName(agent.name); start(); }}><Pencil />Give another name</button>;
  return (
    <form className="naming" onKeyDown={closeOnEscape(stop)} onSubmit={(e) => { e.preventDefault(); save(() => giveName({ what: 'person', id: agent.id, name: name.trim() })); }}>
      <label>Name<input className="field" type="text" autoFocus value={name} maxLength={24} dir="auto" onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} /></label>
      <p className="small">Leave it empty to get the first name back.</p>
      {trouble && <p className="wrong" role="alert">{trouble}</p>}
      <div className="actions"><button type="submit" className="main" aria-disabled={busy}>Save</button><button type="button" onClick={stop}>Cancel</button></div>
    </form>
  );
}
