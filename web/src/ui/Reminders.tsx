import { useEffect, useRef, useState } from 'react';
import type { Routine } from '../../../shared/types.ts';
import { said } from '../api.ts';
import { act, usePlans, useWatch } from '../routines.ts';
import { useStore } from '../store.ts';
import { ago } from './words.ts';

/** Reminders that are ringing, wherever you are in the city. */
export function Reminders() {
  const { space, snapshot } = useStore();
  useWatch(snapshot ? space : ''); // nothing is asked for before the office is open
  const { routines } = usePlans();
  const ringing = (routines ?? []).filter((r) => r.ringing !== null);
  const told = useRef(new Set<string>());
  useEffect(() => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    for (const r of ringing) {
      const key = `${r.id}.${r.ringing}`;
      if (told.current.has(key)) continue;
      told.current.add(key);
      if (document.hidden) new Notification(r.title, { body: r.text, tag: r.id });
    }
  }, [ringing]);
  if (ringing.length === 0) return null;
  return <div className="reminders" role="alert">{ringing.slice(0, 3).map((r) => <Ringing key={r.id} space={space} routine={r} />)}{ringing.length > 3 && <p className="small">And {ringing.length - 3} more</p>}</div>;
}

function Ringing({ space, routine }: { space: string; routine: Routine }) {
  const [trouble, setTrouble] = useState('');
  const go = (what: 'done' | 'later') => (): void => { act(space, routine.id, what).catch((error: unknown) => setTrouble(said(error))); };
  return (
    <section>
      <div><b dir="auto">{routine.title}</b>{routine.text && <p dir="auto">{routine.text}</p>}<span className="small">{ago(routine.ringing!)}</span>{trouble && <p className="wrong">{trouble}</p>}</div>
      <div className="actions"><button type="button" className="main" onClick={go('done')}>Done</button><button type="button" className="plain" onClick={go('later')}>In an hour</button></div>
    </section>
  );
}
