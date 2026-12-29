import { useEffect, useRef, useState } from 'react';
import { isActive } from '../active.ts';
import { wordsFor } from '../../../shared/packs.ts';
import { find, type Hit } from '../find.ts';
import { enterSpace, useStore } from '../store.ts';
import { ago, STATE_TEXT } from './words.ts';

const rowId = (hit: Hit): string => `hit-${hit.kind}-${hit.id}`;

export function Finder() {
  const { finding, snapshot, spaces, space, setup, set } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState('');

  useEffect(() => {
    if (!finding) return dialog.current?.close();
    setTyped('');
    setPicked('');
    dialog.current?.showModal();
    dialog.current?.querySelector('input')?.select();
  }, [finding]);

  const hits = finding && snapshot ? find(snapshot, typed) : [];
  // Kept by name, not by position: live updates reorder the rows.
  const chosen = hits.find((h) => rowId(h) === picked) ?? hits[0];
  const chosenId = chosen ? rowId(chosen) : '';
  useEffect(() => { document.getElementById(chosenId)?.scrollIntoView({ block: 'nearest' }); }, [chosenId]);

  const open = (hit: Hit | undefined): void => {
    if (!hit) return;
    dialog.current?.close(); // first, so the person panel can take the keyboard focus
    set({ finding: false, picked: hit.department.id, focus: hit.kind === 'project' ? { level: 'department', id: hit.id } : { level: 'person', id: hit.id, departmentId: hit.department.id } });
    if (useStore.getState().list) requestAnimationFrame(() => document.getElementById(`room-${hit.department.id}`)?.scrollIntoView({ block: 'start' }));
  };
  const keys = (e: React.KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); open(chosen); return; }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step || !chosen) return;
    e.preventDefault();
    setPicked(rowId(hits[(hits.indexOf(chosen) + step + hits.length) % hits.length]!));
  };

  return (
    <dialog ref={dialog} className="finder" aria-label="Find a project or person" onClose={() => set({ finding: false })}
      onClick={(e) => { if (e.target === dialog.current) set({ finding: false }); }}>
      <div>
        <input ref={input} type="text" role="combobox" aria-expanded={hits.length > 0} aria-controls="hits" aria-activedescendant={chosenId || undefined} aria-label="Find a project or person"
          placeholder={`${wordsFor(setup?.packs ?? [])[0]} or person`} value={typed} dir="auto" autoComplete="off" spellCheck={false} maxLength={80} onChange={(e) => { setTyped(e.target.value); setPicked(''); }} onKeyDown={keys} />
        <ul id="hits" role="listbox" aria-label="Results">
          {hits.map((hit) => (
            <li key={rowId(hit)} id={rowId(hit)} role="option" aria-selected={hit === chosen} onClick={() => open(hit)}>
              {hit.kind === 'project' ? <ProjectRow hit={hit} /> : <PersonRow hit={hit} />}
            </li>
          ))}
        </ul>
        {snapshot && hits.length === 0 && (
          <div className="none">
            <p role="status">Nothing by that name in {snapshot.spaceName}.</p>
            {spaces.filter((s) => s.id !== space).map((s) => <button key={s.id} type="button" onClick={() => { enterSpace(s.id); input.current?.focus(); }}>Look in {s.name}</button>)}
          </div>
        )}
      </div>
    </dialog>
  );
}

function ProjectRow({ hit: { department: d } }: { hit: Extract<Hit, { kind: 'project' }> }) {
  const busy = d.agents.filter(isActive).length;
  const about = busy > 0 ? `${busy} active` : `Last used ${ago(d.lastActiveAt)}`;
  return <><b dir="auto">{d.name}</b><span>{d.group ? `${d.group}, ${about.toLowerCase()}` : about}</span></>;
}

function PersonRow({ hit: { agent: a, department: d } }: { hit: Extract<Hit, { kind: 'person' }> }) {
  return <><b dir="auto">{a.name}</b><span dir="auto">{d.name}</span><span className="state" data-state={a.state}><i aria-hidden="true" />{STATE_TEXT[a.state]}</span></>;
}
