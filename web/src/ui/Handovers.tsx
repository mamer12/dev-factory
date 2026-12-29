import { useState } from 'react';
import type { Handover } from '../../../shared/types.ts';
import { useStore } from '../store.ts';
import { ago } from './words.ts';

const sentence = (h: Handover) => (h.kind === 'assigned'
  ? <><b>{h.from.name}</b> gave <b>{h.to.name}</b> a task</>
  : <><b>{h.from.name}</b> reported back to <b>{h.to.name}</b></>);

export function Handovers() {
  const { snapshot, focus, replay, paused, set } = useStore();
  const [open, setOpen] = useState(false);
  const room = focus.level === 'building' || focus.level === 'place' ? null : focus.level === 'department' ? focus.id : focus.departmentId;
  const all = (snapshot?.handovers ?? []).filter((h) => room === null || h.departmentId === room);
  const latest = all[0];
  if (!latest || !snapshot || focus.level === 'person') return null;
  const here = (h: Handover): boolean => snapshot.departments.some((d) => d.id === h.departmentId && [h.from.id, h.to.id].every((id) => d.agents.some((a) => a.id === id)));
  const watch = (h: Handover): void => { setOpen(false); set({ focus: { level: 'department', id: h.departmentId }, replay: { handover: h, n: (replay?.n ?? 0) + 1 }, paused: false }); };
  return (
    <section className={`handovers ${open ? 'open' : ''}`} aria-label="Task hand-overs">
      <button type="button" className="latest" aria-expanded={open} onClick={() => setOpen(!open)}><i className={latest.kind} aria-hidden="true" />Hand-overs</button>
      {open && (
        <ol>
          {all.slice(0, 12).map((h) => (
            <li key={h.id}>
              <i className={h.kind} aria-hidden="true" />
              <p>{sentence(h)}<span>{h.task}</span></p>
              <time>{ago(h.at)}</time>
              {here(h) && !paused && <button type="button" onClick={() => watch(h)} aria-label={`Watch again: ${h.from.name} and ${h.to.name}`}>Watch</button>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
