import { useEffect, useRef } from 'react';
import type { Agent } from '../../../shared/types.ts';
import { columns } from '../board.ts';
import { useStore } from '../store.ts';
import { ago } from './words.ts';

const MOST = 12;

/** The whiteboard of a project, close enough to read. */
export function Board() {
  const { board, snapshot, set } = useStore();
  const dialog = useRef<HTMLDialogElement>(null);
  const department = snapshot?.departments.find((d) => d.id === board);
  const isOpen = board !== null && department !== undefined;
  useEffect(() => { if (isOpen) dialog.current?.showModal(); else dialog.current?.close(); }, [isOpen]);
  const visit = (agent: Agent): void => { dialog.current?.close(); set({ board: null, focus: { level: 'person', id: agent.id, departmentId: board! } }); };
  return (
    <dialog ref={dialog} className="board" aria-labelledby="board-name" onClose={() => set({ board: null })} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
      {department && (
        <div>
          <header><h2 id="board-name">{department.name}</h2><button type="button" className="plain" onClick={() => dialog.current?.close()}>Close</button></header>
          <div className="columns">
            {columns(department.agents).map(({ id, name, agents }) => (
              <section key={id} data-column={id}>
                <h3>{name}<span>{agents.length}</span></h3>
                {agents.length === 0 && <p className="small">Nobody</p>}
                <ul>{agents.slice(0, MOST).map((a) => <li key={a.id}><button type="button" onClick={() => visit(a)}><b>{a.name}</b><span dir="auto">{a.doing}</span><time>{id === 'doing' && a.activity ? a.activity : ago(a.lastActiveAt)}</time></button></li>)}</ul>
                {agents.length > MOST && <p className="small">and {agents.length - MOST} more</p>}
              </section>
            ))}
          </div>
        </div>
      )}
    </dialog>
  );
}
