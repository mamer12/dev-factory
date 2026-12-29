import { useState } from 'react';
import { byGroup } from '../groups.ts';
import { useStore } from '../store.ts';
import type { Agent, Department } from '../../../shared/types.ts';
import { Follow } from './Follow.tsx';
import { ProjectNaming } from './Naming.tsx';
import { ago, LEVEL_TEXT, STATE_TEXT } from './words.ts';

export function List() {
  const { snapshot } = useStore();
  const [sort, setSort] = useState<'now' | 'project'>('now');
  if (!snapshot) return null;
  const groups = byGroup(snapshot.departments);
  const isGrouped = groups.some((g) => g.group);
  return (
    <main className="list">
      <div className="top">
        <h1>{snapshot.spaceName}</h1>
        <div className="sorts" role="group" aria-label="Sort">
          <button type="button" aria-pressed={sort === 'now'} onClick={() => setSort('now')}>What needs me</button>
          <button type="button" aria-pressed={sort === 'project'} onClick={() => setSort('project')}>By project</button>
        </div>
      </div>
      {sort === 'now' && <Follow snapshot={snapshot} />}
      {/* One flat list, so a project that changes its group moves and keeps the keyboard. */}
      {sort === 'project' && groups.flatMap(({ group, departments }) => [
        ...(isGrouped ? [<h2 key={`group:${group}`} className="group-name" dir="auto">{group || 'No group'}</h2>] : []),
        ...departments.map((d) => <Project key={d.id} department={d} as={isGrouped ? 'h3' : 'h2'} />),
      ])}
      {snapshot.unsorted > 0 && <p className="small">{snapshot.unsorted} project {snapshot.unsorted === 1 ? 'folder is' : 'folders are'} not in any space yet. Give them a place under View, Set up again.</p>}
    </main>
  );
}

function Project({ department: d, as: Heading }: { department: Department; as: 'h2' | 'h3' }) {
  const { set } = useStore();
  return (
    <section aria-labelledby={`room-${d.id}`}>
      <div className="title"><Heading id={`room-${d.id}`}>{d.name}{d.agents.length === 0 && <span>Closed for now, last used {ago(d.lastActiveAt)}</span>}</Heading><ProjectNaming department={d} quiet /></div>
      {d.agents.length > 0 && (
        <ul>
          {ordered(d.agents).map(({ agent: a, depth }) => (
            <li key={a.id} style={{ '--depth': depth } as React.CSSProperties}>
              <button type="button" data-state={a.state} onClick={() => set({ focus: { level: 'person', id: a.id, departmentId: d.id } })}>
                <span className="name"><b>{a.name}</b><span>{LEVEL_TEXT[a.level]}, {a.model || 'model unknown'}{a.tool && `, in ${a.tool}`}</span></span>
                <span className="doing" dir="auto">{a.doing}</span>
                <span className="state" data-state={a.state}><i aria-hidden="true" />{STATE_TEXT[a.state]}</span>
                <time>{ago(a.lastActiveAt)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Everyone directly under the person who gave them the work. */
function ordered(agents: readonly Agent[]): { agent: Agent; depth: number }[] {
  const ids = new Set(agents.map((a) => a.id));
  const below = (id: string | null, depth: number): { agent: Agent; depth: number }[] => agents
    .filter((a) => (id === null ? !a.assignedBy || !ids.has(a.assignedBy) : a.assignedBy === id))
    .flatMap((agent) => [{ agent, depth }, ...(depth < 6 ? below(agent.id, depth + 1) : [])]);
  return below(null, 0);
}
