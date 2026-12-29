import { useState } from 'react';
import type { Routine, RoutineDraft } from '../../../shared/types.ts';
import { sayTime, sayWhen } from '../../../shared/when.ts';
import { said } from '../api.ts';
import { openChat } from '../chats.ts';
import { act, STARTERS, usePlans } from '../routines.ts';
import { useStore } from '../store.ts';
import { useFocusTrip } from './focus.ts';
import { RoutineForm } from './RoutineForm.tsx';

type Writing = { id: string | null; start: Partial<RoutineDraft> } | null;

/** Reminders for you and work that comes round by itself. */
export function Routines() {
  const { focus, snapshot, space, back } = useStore();
  const isHere = focus.level === 'place' && focus.id === 'routines';
  const heading = useFocusTrip(isHere ? 'routines' : null);
  const { routines, trouble } = usePlans();
  const [writing, setWriting] = useState<Writing>(null);
  if (!isHere) return null;
  const projects = snapshot?.departments ?? [];
  const nameOf = (id: string | null): string => projects.find((d) => d.id === id)?.name ?? '';
  return (
    <main className="list office routines">
      <div className="top"><h1 ref={heading} tabIndex={-1}>Routines</h1><button type="button" className="plain" onClick={back}>Close</button></div>
      <p className="lead">Reminders for you, and work your team does at set times. They run while Dev Factory is open.</p>
      {writing ? <RoutineForm key={writing.id ?? 'new'} space={space} id={writing.id} start={writing.start} projects={projects} close={() => setWriting(null)} /> : (
        <>
          <div className="actions">
            <button type="button" className="main" onClick={() => setWriting({ id: null, start: {} })}>New routine</button>
            <button type="button" className="plain" onClick={() => setWriting({ id: null, start: { work: null } })}>New reminder</button>
            <Outside />
          </div>
          {trouble && <p className="wrong" role="alert">{trouble}</p>}
          {routines === null ? !trouble && <p className="lead" role="status">Looking for your routines…</p> : routines.length > 0 ? (
            <ul className="plans">{routines.map((r) => <Plan key={r.id} space={space} routine={r} project={nameOf(r.projectId)} change={() => setWriting({ id: r.id, start: r })} />)}</ul>
          ) : (
            <section className="starters"><h2>Start with one of these</h2>
              <ul>{STARTERS.map(({ title, text, days, time }) => (
                <li key={title}><button type="button" onClick={() => setWriting({ id: null, start: { title, text, when: { type: 'days', days, time } } })}><b>{title}</b><span>{sayWhen({ type: 'days', days, time })}</span></button></li>
              ))}</ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}

/** Asks the browser once, and only after a press. */
function Outside() {
  const [state, setState] = useState(() => ('Notification' in window ? Notification.permission : 'denied'));
  if (state !== 'default') return null;
  return <button type="button" className="plain" onClick={() => void Notification.requestPermission().then(setState)}>Also remind me outside this window</button>;
}

function Plan({ space, routine: r, project, change }: { space: string; routine: Routine; project: string; change: () => void }) {
  const [trouble, setTrouble] = useState('');
  const [isBusy, setBusy] = useState(false);
  const [isSure, setSure] = useState(false);
  const go = async (what: Parameters<typeof act>[2]): Promise<void> => {
    if (isBusy) return;
    setBusy(true);
    setTrouble('');
    try { await act(space, r.id, what); } catch (error) { setTrouble(said(error)); }
    setBusy(false);
  };
  const isOver = !r.isOn && r.when.type === 'once' && r.when.at < Date.now();
  return (
    <li data-off={!r.isOn || undefined}>
      <div>
        <h2 dir="auto">{r.title}</h2>
        <p>{[r.work ? project || 'A project that is not here now' : 'Reminder', sayWhen(r.when)].join(' · ')}</p>
        <p className="small">{r.isOn && r.nextAt ? `Next ${sayTime(r.nextAt)}` : isOver ? 'Over' : 'Paused'}{r.last && r.last.how !== 'started' && <span className="wrong"> {r.last.how === 'missed' ? `Skipped ${sayTime(r.last.at)}.` : ''} {r.last.note}</span>}</p>
        {r.last?.how === 'started' && r.last.chatId && r.projectId && <button type="button" className="see" onClick={() => openChat(r.projectId!, r.last!.chatId!)}>See the last one, {sayTime(r.last.at)}</button>}
        {trouble && <p className="wrong" role="alert">{trouble}</p>}
      </div>
      <div className="actions">
        {isSure ? <><button type="button" className="plain" onClick={() => void go('remove')}>Yes, remove it</button><button type="button" className="plain" autoFocus onClick={() => setSure(false)}>Keep it</button></> : (
          <>
            {r.work && <button type="button" className="plain" disabled={isBusy} onClick={() => void go('run')}>Run now</button>}
            {!isOver && <button type="button" className="plain" disabled={isBusy} onClick={() => void go(r.isOn ? 'pause' : 'resume')}>{r.isOn ? 'Pause' : 'Resume'}</button>}
            <button type="button" className="plain" onClick={change}>Change</button>
            <button type="button" className="plain" onClick={() => setSure(true)}>Remove</button>
          </>
        )}
      </div>
    </li>
  );
}
