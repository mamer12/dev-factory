import { useEffect, useRef, useState } from 'react';
import type { Idea, IdeaRoom, IdeaState } from '../../../shared/types.ts';
import { tidyThought } from '../../../shared/text.ts';
import { said } from '../api.ts';
import { folderName, LONGEST_NEW } from '../../../shared/new-project.ts';
import { arrives, makeProject, mark, money, openRoom, useRuns } from '../ideas.ts';
import { prepareChat } from '../chats.ts';
import { workFrom } from '../drafts.ts';
import { useStore } from '../store.ts';
import { useFocusTrip } from './focus.ts';

const SIZES: Readonly<Record<Idea['size'], string>> = { small: 'An hour or two', medium: 'A day or two', big: 'More than two days' };

/** Ideas for one project. Nothing is sent before the button is pressed, and the list shows exactly what would be. */
export function Ideas() {
  const { focus, snapshot, space, back } = useStore();
  const here = focus.level === 'place' && focus.id === 'ideas';
  const heading = useFocusTrip(here ? 'ideas' : null);
  const [chosen, setChosen] = useState('');
  const projects = snapshot?.departments ?? [];
  const project = projects.find((d) => d.id === chosen) ?? projects[0];
  // Live updates sort the projects anew. The choice stays where it is.
  useEffect(() => { if (here && project && project.id !== chosen) setChosen(project.id); }, [here, project, chosen]);
  if (!here) return null;
  return (
    <main className="list office ideas">
      <div className="top"><h1 ref={heading} tabIndex={-1}>Ideas</h1><button type="button" className="plain" onClick={back}>Close</button></div>
      <p className="lead">Stuck, curious or just bored? Pick a project and see what could come next.</p>
      {!project ? <p className="lead">There is no project here yet.</p> : (
        <>
          <label className="pick">Project
            <select className="field" value={project.id} onChange={(e) => setChosen(e.target.value)}>{projects.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </label>
          <Studio key={`${space}.${project.id}`} project={project.id} />
        </>
      )}
    </main>
  );
}

function Studio({ project }: { project: string }) {
  const { space } = useStore();
  const [room, setRoom] = useState<IdeaRoom | null>(null);
  const [thought, setThought] = useState('');
  const [trouble, setTrouble] = useState('');
  const [turn, setTurn] = useState(0);
  const wall = useRef<HTMLUListElement>(null);
  const { running, last, ended, think } = useRuns();
  const key = `${space}.${project}`;
  const isThinking = running === key;
  const isElsewhere = running !== null && !isThinking;
  const outcome = last[key];

  useEffect(() => {
    const stop = new AbortController();
    openRoom(space, project, stop.signal).then(setRoom, (error: unknown) => { if (!stop.signal.aborted) setTrouble(said(error)); });
    return () => stop.abort();
  }, [space, project, turn, ended]);

  const own = tidyThought(thought);
  const go = async (): Promise<void> => {
    if (!room || running || room.blocked) return;
    setTrouble('');
    if (await think(key, space, room.listId, own)) setThought('');
  };
  const put = async (id: string, state: IdeaState): Promise<void> => {
    setTrouble('');
    if (state !== 'kept') wall.current?.focus({ preventScroll: true }); // its button may go away with it
    try { await mark(space, id, state); setTurn((n) => n + 1); } catch (error) { setTrouble(said(error)); }
  };

  if (!room) return trouble ? <p className="wrong" role="alert">{trouble}</p> : <p className="lead" role="status">Opening the studio…</p>;
  const lines = [...room.lines, ...(own ? [`The owner's own thought: ${own}`] : [])];
  const [open, declined] = [room.cards.filter((c) => c.state !== 'no_thanks'), room.cards.filter((c) => c.state === 'no_thanks')];
  return (
    <>
      <form className="spark" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <label>Your own thought first, if you have one
          <textarea className="field" rows={2} maxLength={1000} value={thought} readOnly={isThinking} placeholder="What if…" onChange={(e) => setThought(e.target.value)} />
        </label>
        <details>
          <summary>See exactly what Claude will read ({lines.length} {lines.length === 1 ? 'line' : 'lines'})</summary>
          <ul className="reads">{lines.map((l, i) => <li key={`${i}${l}`} dir="auto">{l}</li>)}</ul>
        </details>
        <button type="submit" className="go" aria-disabled={running !== null || room.blocked !== null}>{isThinking ? 'Thinking…' : 'Give me ideas'}</button>
        <p className="lead">Sends these lines to Anthropic with your Claude login. Each time stops at about {money(room.mostPerRunUsd)} worth of your plan. This month in this space: {money(room.spentUsd)} of {money(room.limitUsd)}.</p>
        {room.blocked && <p className="wrong" role="alert">{room.blocked}</p>}
        {(trouble || outcome?.trouble) && <p className="wrong" role="alert">{trouble || outcome?.trouble}</p>}
        <p className="lead" role="status">{isThinking ? 'Usually ready within a minute. You can close this page, the ideas will be here.' : isElsewhere ? 'Still thinking about another project. One at a time.' : outcome?.news}</p>
      </form>
      <ul className="wall" ref={wall} tabIndex={-1} aria-label="Your ideas">{open.map((c) => <Note key={c.id} idea={c} put={put} start={() => { if (c.state === 'new') void put(c.id, 'kept'); prepareChat(space, project, workFrom(c)); }}
        grow={async (name, isWanted) => {
          const { id } = await makeProject(space, project, name, `${c.why}\n\nFirst step: ${c.firstStep}`.slice(0, LONGEST_NEW.notes));
          if (c.state === 'new') void put(c.id, 'kept');
          const isThere = await arrives(space, id);
          if (isThere && isWanted()) prepareChat(space, id, workFrom(c));
        }} />)}</ul>
      {declined.length > 0 && (
        <details className="declined"><summary>No thanks ({declined.length})</summary>
          <ul>{declined.map((c) => <li key={c.id}><span dir="auto">{c.title}</span><button type="button" className="plain" aria-label={`Bring back ${c.title}`} onClick={() => void put(c.id, 'new')}>Bring back</button></li>)}</ul>
        </details>
      )}
    </>
  );
}

function Note({ idea, put, start, grow }: { idea: Idea; start: () => void; /** Makes it a project of its own. */ grow: (name: string, isWanted: () => boolean) => Promise<void>; put: (id: string, state: IdeaState) => Promise<void> }) {
  const isKept = idea.state === 'kept';
  const [name, setName] = useState(idea.title.slice(0, LONGEST_NEW.name));
  const [isNaming, setNaming] = useState(false);
  const [isMade, setMade] = useState(false);
  const isOpen = useRef(true);
  useEffect(() => { isOpen.current = true; return () => { isOpen.current = false; }; }, []);
  const [trouble, setTrouble] = useState('');
  const [isMaking, setMaking] = useState(false);
  const make = async (): Promise<void> => {
    if (!folderName(name) || isMaking) return;
    setMaking(true);
    setTrouble('');
    try { await grow(name, () => isOpen.current); setNaming(false); setMade(true); } catch (error) { setTrouble(said(error)); }
    setMaking(false);
  };
  return (
    <li className="idea" data-kept={isKept || undefined}>
      <h2 dir="auto">{idea.title}</h2>
      <p dir="auto">{idea.why}</p>
      <dl><dt>Because of</dt><dd dir="auto">{idea.basedOn}</dd><dt>First step</dt><dd dir="auto">{idea.firstStep}</dd><dt>Size</dt><dd>{SIZES[idea.size]}</dd></dl>
      <div className="actions">
        <button type="button" className="plain" aria-label={`Start on it: ${idea.title}`} title="Opens a new chat with this idea filled in. Nothing is sent yet." onClick={start}>Start on it</button>
        <button type="button" className="plain" aria-expanded={isNaming} disabled={isMaking} aria-label={`New project: ${idea.title}`} onClick={() => { setNaming(!isNaming); setMade(false); }}>New project</button>
        <button type="button" className="plain" aria-pressed={isKept} aria-label={`${isKept ? 'Kept' : 'Keep'}: ${idea.title}`} onClick={() => void put(idea.id, isKept ? 'new' : 'kept')}>{isKept ? 'Kept' : 'Keep'}</button>
        <button type="button" className="plain" aria-label={`No thanks: ${idea.title}`} onClick={() => void put(idea.id, 'no_thanks')}>No thanks</button>
      </div>
      {isMade && <p role="status">The project is made. You find it in the town and in Chats.</p>}
      {isNaming && (
        <form className="grow" onSubmit={(e) => { e.preventDefault(); void make(); }}>
          <label>Name of the new project<input className="field" autoFocus dir="auto" maxLength={LONGEST_NEW.name} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <p>{folderName(name) ? <>Makes the folder “<bdi>{folderName(name)}</bdi>” next to this project, with a short README. Then a new chat opens with the idea filled in.</> : 'Use at least one letter or number.'}</p>
          {trouble && <p className="wrong" role="alert">{trouble}</p>}
          <button type="submit" className="plain" disabled={!folderName(name) || isMaking}>{isMaking ? 'Making it…' : 'Make the project'}</button>
        </form>
      )}
    </li>
  );
}
