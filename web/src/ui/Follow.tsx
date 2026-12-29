import { useEffect, useState } from 'react';
import type { Snapshot } from '../../../shared/types.ts';
import { HOURS, lanes, type Row } from '../follow.ts';
import { useStore } from '../store.ts';
import { ago, STATE_TEXT } from './words.ts';

const TICK_MS = 30_000;
/** Longer lanes open on request, so "Quiet" never pushes the rest away. */
const MOST = { needs_you: Infinity, working: Infinity, waiting_helper: Infinity, finished: 6, quiet: 4 } as const;

/** Every agent of every project on one page, most urgent first. */
export function Follow({ snapshot }: { snapshot: Snapshot }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), TICK_MS); return () => clearInterval(t); }, []);
  const all = lanes(snapshot, now);
  if (!all.length) return <p className="lead">Nobody did anything in the last {HOURS} hours.</p>;
  return (
    <div className="follow">
      <p className="scale" aria-hidden="true"><span>{HOURS} hours ago</span><span>{HOURS / 2} hours ago</span><span>Now</span></p>
      {all.map((lane) => <LaneOf key={lane.state} {...lane} />)}
    </div>
  );
}

function LaneOf({ state, title, rows }: { state: keyof typeof MOST; title: string; rows: Row[] }) {
  const [isOpen, setOpen] = useState(false);
  const shown = isOpen ? rows : rows.slice(0, MOST[state]);
  return (
    <section data-state={state} aria-labelledby={`lane-${state}`}>
      <h2 id={`lane-${state}`}><i aria-hidden="true" />{title}<span>{rows.length}</span></h2>
      <ul>{shown.map((r) => <Line key={r.agent.id} {...r} />)}</ul>
      {rows.length > MOST[state] && <button type="button" className="plain" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>{isOpen ? 'Show fewer' : `Show ${rows.length - shown.length} more`}</button>}
    </section>
  );
}

function Line({ agent: a, department: d, bar }: Row) {
  const { set } = useStore();
  return (
    <li>
      <button type="button" data-state={a.state} onClick={() => set({ focus: { level: 'person', id: a.id, departmentId: d.id } })}>
        <span className="who"><b>{a.name}</b><span dir="auto">{d.name}</span></span>
        <span className="doing" dir="auto">{a.activity || a.doing}{a.activity && a.doing && <small>{a.doing}</small>}</span>
        <span className="day" aria-hidden="true"><i style={{ left: `${bar.left}%`, width: `${bar.wide}%` }} /></span>
        <time><span className="hidden">{STATE_TEXT[a.state]}, last seen </span>{ago(a.lastActiveAt)}</time>
      </button>
    </li>
  );
}
