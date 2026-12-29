import { useEffect, useState } from 'react';
import type { Agent, Brief as Facts, Department, Snapshot } from '../../../shared/types.ts';
import { activeText, isActive } from '../active.ts';
import { greeting } from '../greeting.ts';
import { shelves } from '../parcels.ts';
import { usePlans } from '../routines.ts';
import { save, saved, useStore } from '../store.ts';
import { today } from '../today.ts';
import { openChat } from '../chats.ts';
import { PAPERS } from '../papers.ts';
import { PlanMeters } from './Meter.tsx';
import { ProjectNaming } from './Naming.tsx';
import { ago, howMany } from './words.ts';

const REFRESH_MS = 30_000;
const MOST_PEOPLE = 4;
const MOST_ACTIVE = 8;
const LEVELS = ['manager', 'team_lead', 'staff', 'bot'] as const;
interface Someone { agent: Agent; department: Department }

/** What git says about one project. Asked again while you stay. */
function useFacts(space: string, project: string | null): Facts | null {
  const [facts, setFacts] = useState<{ of: string; facts: Facts } | null>(null);
  const key = `${space}.${project}`;
  useEffect(() => {
    if (!project) return;
    const stop = new AbortController();
    const ask = async (): Promise<void> => {
      try {
        const response = await fetch(`/api/brief?${new URLSearchParams({ space, project })}`, { signal: stop.signal });
        if (response.ok) setFacts({ of: key, facts: (await response.json()) as Facts });
      } catch (error) {
        if (!stop.signal.aborted) console.warn('[brief]', error);
      }
    };
    void ask();
    const timer = setInterval(() => void ask(), REFRESH_MS);
    return () => { stop.abort(); clearInterval(timer); };
  }, [space, project, key]);
  return facts?.of === key ? facts.facts : null;
}

/** The place you are in, in a few lines: what needs you, what is going on, what changed, which branch. */
export function Brief() {
  const { snapshot, space, focus, setup, set } = useStore();
  const [wanted, setOpen] = useState(saved('brief') !== 'closed');
  const project = focus.level === 'department' ? focus.id : null;
  const facts = useFacts(space, project);
  const atDesk = focus.level === 'place' && focus.id === 'reception';
  const open = wanted || atDesk;
  if (!snapshot || focus.level === 'person' || (focus.level === 'place' && !atDesk)) return null;
  const here = project ? snapshot.departments.filter((d) => d.id === project) : snapshot.departments;
  if (!here.length && project) return null;
  const parcels = project ? 0 : shelves(snapshot.parcels).fresh.length;
  const all: Someone[] = here.flatMap((department) => department.agents.map((agent) => ({ agent, department })));
  const need = all.filter(({ agent }) => agent.state === 'needs_you');
  const now = all.filter(({ agent }) => agent.rank === 'lead' && isActive(agent)).toSorted((a, b) => b.agent.lastActiveAt - a.agent.lastActiveAt);
  const active = all.map(({ agent }) => agent).filter(isActive);
  const last = all.filter(({ agent }) => agent.state === 'finished' || agent.state === 'quiet').toSorted((a, b) => b.agent.lastActiveAt - a.agent.lastActiveAt).slice(0, 1);
  const visit = ({ agent, department }: Someone): void => set({ focus: { level: 'person', id: agent.id, departmentId: department.id } });
  const toggle = (): void => { save('brief', open ? 'closed' : 'open'); setOpen(!open); if (atDesk && open) set({ focus: { level: 'building' } }); };
  return (
    <section className="brief" aria-label={project ? `Brief on ${here[0]!.name}` : 'Brief on everything'}>
      <button type="button" aria-expanded={open} onClick={toggle}>
        {need.length > 0 && <span className="count">{need.length}</span>}
        {need.length ? (need.length === 1 ? 'needs you' : 'need you') : active.length ? '' : 'Nothing needs you'}
        {active.length > 0 && <span className="live"><i aria-hidden="true" />{activeText(active)} active</span>}
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div className="body">
          {!project && <p className="hello" role="status">{greeting(snapshot, setup?.callMe ?? '')}</p>}
          {atDesk && <TodayBoard snapshot={snapshot} />}
          {atDesk && <PlanMeters />}
          <People title="" list={need} visit={visit} wide={!project} />
          <People title="Active now" list={now} visit={visit} wide={!project} most={MOST_ACTIVE} />
          {parcels > 0 && <button type="button" className="go" onClick={() => set({ focus: { level: 'place', id: 'deliveries' } })}>See {parcels === 1 ? 'the finished job' : `${parcels} finished jobs`}</button>}
          {!project && snapshot.unsorted > 0 && <button type="button" className="go quiet" onClick={() => set({ settingUp: true, list: false, focus: { level: 'building' } })}>{snapshot.unsorted === 1 ? 'One new folder has' : `${snapshot.unsorted} new folders have`} no place yet</button>}
          {project && !now.length && <People title="Last seen" list={last} visit={visit} wide={false} />}
          {project && all.length > 0 && (
            <div>
              <h3>Who is here</h3>
              <p className="levels">{LEVELS.map((level) => [level, all.filter(({ agent }) => agent.level === level).length] as const).filter(([, n]) => n > 0).map(([level, n]) => <span key={level}>{howMany(n, level)}</span>)}</p>
            </div>
          )}
          {facts && facts.changes.length > 0 && (
            <div>
              <h3>What changed</h3>
              <ul>{facts.changes.slice(0, 3).map((c) => <li key={`${c.at}${c.what}`}><span dir="auto">{c.what}</span><time>{ago(c.at)}</time></li>)}</ul>
            </div>
          )}
          {facts?.latest && (
            <div>
              <h3>Latest branch</h3>
              <p className="branch"><svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><path d="M6 6.500v7M6 11c0-2.500 8-1 8-4.500M6 4a1.500 1.500 0 1 0 0 .01M6 15a1.500 1.500 0 1 0 0 .01M14 5a1.500 1.500 0 1 0 0 .01" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" /></svg>{facts.latest.name}</p>
              {facts.current && facts.current !== facts.latest.name && <p className="small">Open now: {facts.current}</p>}
              {facts.unsaved > 0 && <p className="small">{facts.unsaved} changed {facts.unsaved === 1 ? 'file' : 'files'} not committed</p>}
            </div>
          )}
          {project && all.length > 0 && <button type="button" className="go quiet" onClick={() => set({ board: project })}>Read the whiteboard</button>}
          {project && <button type="button" className="go quiet" onClick={() => openChat(project, PAPERS)}>Documents</button>}
          {project && <ProjectNaming key={project} department={here[0]!} />}
        </div>
      )}
    </section>
  );
}

const MOST_TODAY = 4;

/** The day so far, at the reception desk. */
function TodayBoard({ snapshot }: { snapshot: Snapshot }) {
  const { routines, space } = usePlans();
  const { set } = useStore();
  const { finished, started, slipped } = today(snapshot, space === snapshot.space ? routines ?? [] : []);
  const at = (time: number): string => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (!finished.length && !started.length && !slipped.length) return <div><h3>Today</h3><p className="small">Nothing yet. The day is still young.</p></div>;
  return (
    <div className="today">
      <h3>Today</h3>
      <p className="levels"><span><b>{finished.length}</b> finished</span><span><b>{started.length}</b> started</span>{slipped.length > 0 && <span className="bad"><b>{slipped.length}</b> did not run</span>}</p>
      <ul>
        {slipped.map(({ id, title, why }) => <li key={id}><button type="button" onClick={() => set({ focus: { level: 'place', id: 'routines' } })}><b>{title}</b><span dir="auto">{why}</span></button></li>)}
        {finished.slice(0, MOST_TODAY).map((p) => <li key={p.agentId}><button type="button" onClick={() => set({ focus: { level: 'person', id: p.agentId, departmentId: p.departmentId } })}><b>{p.from}</b> finished at {at(p.at)}<span dir="auto">{p.title}</span></button></li>)}
        {finished.length > MOST_TODAY && <li className="small">and {finished.length - MOST_TODAY} more finished</li>}
      </ul>
    </div>
  );
}

function People({ title, list, visit, wide, most = MOST_PEOPLE }: { title: string; list: readonly Someone[]; visit: (who: Someone) => void; wide: boolean; most?: number }) {
  if (!list.length) return null;
  return (
    <div>
      {title && <h3>{title}</h3>}
      <ul>
        {list.slice(0, most).map((who) => (
          <li key={who.agent.id}><button type="button" data-state={who.agent.state} onClick={() => visit(who)}><i aria-hidden="true" /><b>{who.agent.name}</b>{wide && `, ${who.department.name}`}{who.agent.helpers > 0 && <em>{who.agent.helpers} {who.agent.helpers === 1 ? 'helper' : 'helpers'}</em>}<span dir="auto">{who.agent.doing}</span></button></li>
        ))}
        {list.length > most && <li className="small">and {list.length - most} more</li>}
      </ul>
    </div>
  );
}
