import { useEffect, useState } from 'react';
import type { Contents, Filed, Parcel } from '../../../shared/types.ts';
import { shelves } from '../parcels.ts';
import { fileParcels, findAgent, useStore } from '../store.ts';
import { useFocusTrip } from './focus.ts';
import { ago } from './words.ts';

/** A note that is being written. It survives closing the panel. */
interface Note { agentId: string; text: string; copied: boolean }
interface Doing { note: Note | null; write: (note: Note | null) => void; file: (parcels: readonly Parcel[], how: Filed) => void }

/** Finished work, one parcel per job. Accepting only puts a tick next to it. */
export function Deliveries() {
  const { snapshot, focus, parcelTrouble, back } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const here = focus.level === 'place' && focus.id === 'deliveries';
  const heading = useFocusTrip(here ? 'deliveries' : null);
  if (!here || !snapshot) return null;
  const nameOf = (p: Parcel): string => snapshot.departments.find((d) => d.id === p.departmentId)?.name ?? '';
  const { fresh, older, filed } = shelves(snapshot.parcels);
  // The button that was pressed goes away with its parcel, so the keyboard waits at the top.
  const file: Doing['file'] = (parcels, how) => { heading.current?.focus(); void fileParcels(parcels, how); };
  const doing: Doing = { note, write: setNote, file };
  const row = (p: Parcel) => <Row key={p.agentId} parcel={p} doing={doing} project={nameOf(p)} open={open === p.agentId} toggle={() => setOpen(open === p.agentId ? null : p.agentId)} />;
  return (
    <aside className="panel deliveries" aria-label="Deliveries">
      <button type="button" className="close" onClick={back}>Close</button>
      <h2 ref={heading} tabIndex={-1}>Deliveries</h2>
      <p className="who">{fresh.length ? `${fresh.length} finished ${fresh.length === 1 ? 'job' : 'jobs'} to look at` : 'Nothing new on the shelf. Finished work lands here.'}</p>
      {parcelTrouble && <p className="wrong" role="alert">{parcelTrouble}</p>}
      <ul>{fresh.map(row)}</ul>
      {fresh.length > 1 && <button type="button" className="plain" onClick={() => file(fresh, 'kept')}>Accept all {fresh.length}</button>}
      {older.length > 0 && (
        <details>
          <summary>Older than three days ({older.length})</summary>
          <ul>{older.map(row)}</ul>
          <button type="button" className="plain" onClick={() => file(older, 'kept')}>Accept all older ones</button>
        </details>
      )}
      {filed.length > 0 && (
        <details>
          <summary>Looked at already ({filed.length})</summary>
          <ul>{filed.map((p) => <li key={p.agentId} className="past"><span><b dir="auto">{p.title}</b><span>{p.filed === 'kept' ? 'Accepted' : 'Sent back'}, {nameOf(p)}</span></span><button type="button" className="plain" onClick={() => file([p], null)} aria-label={`Put ${p.title} back on the shelf`}>Put back</button></li>)}</ul>
        </details>
      )}
    </aside>
  );
}

function Row({ parcel, doing, project, open, toggle }: { parcel: Parcel; doing: Doing; project: string; open: boolean; toggle: () => void }) {
  return (
    <li className="parcel" data-open={open || undefined}>
      <button type="button" aria-expanded={open} onClick={toggle}>
        <i aria-hidden="true" /><span><b dir="auto">{parcel.title}</b><span>{parcel.from}, {project}</span></span><time>{ago(parcel.at)}</time>
      </button>
      {open && <Inside parcel={parcel} doing={doing} />}
    </li>
  );
}

function useContents(parcel: Parcel): Contents | null {
  const { space } = useStore();
  const [contents, setContents] = useState<Contents | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/parcel?${new URLSearchParams({ space, agent: parcel.agentId })}`, { signal: stop.signal })
      .then(async (r) => { if (r.ok) setContents((await r.json()) as Contents); })
      .catch((error: unknown) => { if (!stop.signal.aborted) console.warn('[parcel]', error); });
    return () => stop.abort();
  }, [space, parcel.agentId, parcel.at]);
  return contents;
}

function Inside({ parcel, doing }: { parcel: Parcel; doing: Doing }) {
  const { snapshot, set } = useStore();
  const contents = useContents(parcel);
  const there = findAgent(snapshot, parcel.agentId);
  if (doing.note?.agentId === parcel.agentId) return <SendBack parcel={parcel} note={doing.note} doing={doing} />;
  return (
    <div className="inside">
      {parcel.says && <p dir="auto">{parcel.says}</p>}
      <p className="small">{parcel.from} says it is done. Nobody has checked it yet.{parcel.helpers > 0 && ` ${parcel.helpers} ${parcel.helpers === 1 ? 'helper' : 'helpers'} took part.`}</p>
      {contents && contents.total > 0 && (
        <div>
          <h3>{contents.total === 1 ? 'One change was' : `${contents.total} changes were`} saved in this project meanwhile</h3>
          <ul>{contents.changes.slice(0, 4).map((c) => <li key={`${c.at}${c.what}`} dir="auto">{c.what}</li>)}</ul>
        </div>
      )}
      <div className="actions">
        <button type="button" className="main" onClick={() => doing.file([parcel], 'kept')}>Accept</button>
        <button type="button" onClick={() => doing.write({ agentId: parcel.agentId, text: '', copied: false })}>Send back</button>
        {there && <button type="button" onClick={() => set({ focus: { level: 'person', id: there.agent.id, departmentId: there.department.id } })}>Visit {parcel.from}</button>}
      </div>
    </div>
  );
}

/** There is no supported way to write into a running session, so the note is prepared and you paste it there. */
function SendBack({ parcel, note, doing }: { parcel: Parcel; note: Note; doing: Doing }) {
  const [trouble, setTrouble] = useState('');
  const text = note.text.trim();
  const copy = async (): Promise<void> => {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); } catch { setTrouble('The browser did not allow copying. Select the text and copy it yourself, then press Done.'); }
    doing.write({ ...note, copied: true });
  };
  const done = (): void => { doing.write(null); doing.file([parcel], 'sent_back'); };
  return (
    <form className="inside" onSubmit={(e) => { e.preventDefault(); if (note.copied) done(); else void copy(); }}>
      <label>What should be different?
        <textarea autoFocus rows={3} maxLength={2000} value={note.text} dir="auto" onChange={(e) => doing.write({ ...note, text: e.target.value, copied: false })} />
      </label>
      <p className="small" role="status">{note.copied && !trouble ? 'Copied. Now paste' : 'This copies your note. Then paste'} it into “{parcel.title}” in {parcel.tool ?? 'Claude Code'}, and {parcel.from} carries on from there.</p>
      {trouble && <p className="wrong" role="alert">{trouble}</p>}
      <div className="actions"><button type="submit" className="main" disabled={!text}>{note.copied ? 'Done' : 'Copy note'}</button><button type="button" onClick={() => doing.write(null)}>Cancel</button></div>
    </form>
  );
}
