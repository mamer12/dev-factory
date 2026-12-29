import { useEffect, useMemo, useState } from 'react';
import type { Agent, Contents, Department } from '../../../shared/types.ts';
import { historyOf, KIND_TEXT } from '../history.ts';
import { useStore } from '../store.ts';
import { ago } from './words.ts';

const FIRST = 5;

/** What the records say this agent has done. */
export function History({ agent, department }: { agent: Agent; department: Department }) {
  const { snapshot, space } = useStore();
  const [saved, setSaved] = useState<Contents | null>(null);
  const [isLost, setLost] = useState(false);
  const [isOpen, setOpen] = useState(false);
  // Only a session has a folder of its own to look into. While it works, git is asked again when a job is handed over, not every second.
  const isLead = agent.rank === 'lead';
  const handovers = snapshot?.handovers.filter((h) => h.from.id === agent.id || h.to.id === agent.id) ?? [];
  const turn = `${agent.state}.${handovers.length}`;
  useEffect(() => {
    if (!isLead || !space) return;
    const stop = new AbortController();
    setLost(false);
    fetch(`/api/parcel?${new URLSearchParams({ space, agent: agent.id })}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() as Promise<Contents> : Promise.reject(new Error(String(r.status)))))
      .then(setSaved)
      .catch(() => { if (!stop.signal.aborted) setLost(true); });
    return () => stop.abort();
  }, [agent.id, space, isLead, turn]);
  const events = useMemo(() => historyOf(agent, department, handovers, saved?.changes), [agent, department, snapshot, saved]);
  const says = snapshot?.parcels.find((p) => p.agentId === agent.id)?.says;
  const shown = isOpen ? events : events.slice(0, FIRST);
  return (
    <section className="history" aria-labelledby="history">
      <h3 id="history">What {agent.name} has done</h3>
      {says && <blockquote dir="auto">{says}</blockquote>}
      <ol>{shown.map((e, i) => {
        const about = KIND_TEXT[e.kind](e.who ?? '');
        return <li key={`${e.at}.${e.kind}.${i}`} data-kind={e.kind}><time>{ago(e.at)}</time><p dir="auto">{e.text}</p>{about && <small>{about}</small>}</li>;
      })}</ol>
      {events.length > FIRST && <button type="button" className="plain" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>{isOpen ? 'Show fewer' : `Show ${events.length - shown.length} more`}</button>}
      {isLost && <p className="small">The saved changes could not be read just now.</p>}
    </section>
  );
}
