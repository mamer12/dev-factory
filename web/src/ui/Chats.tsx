import { type ReactNode, useState } from 'react';
import type { ChatInfo } from '../../../shared/types.ts';
import { NEW, useChatList, useDesk } from '../chats.ts';
import { useStore } from '../store.ts';
import { useFocusTrip } from './focus.ts';
import { ONE_PAPER, PAPERS } from '../papers.ts';
import { OnePaper, Papers } from './Papers.tsx';
import { NewChat } from './NewChat.tsx';
import { Talk } from './Talk.tsx';
import { ago } from './words.ts';

const STATUS: Readonly<Record<NonNullable<ChatInfo['status']>, string>> = { working: 'Working', asking: 'Needs your answer', ready: 'Open here', failed: 'Stopped', elsewhere: 'Open elsewhere' };

/** Your conversations, one project at a time. */
export function Chats() {
  const { focus, snapshot, space, back } = useStore();
  const { open, show } = useDesk();
  const isHere = focus.level === 'place' && focus.id === 'chats';
  const heading = useFocusTrip(isHere ? 'chats' : null);
  if (!isHere) return null;
  const projects = snapshot?.departments ?? [];
  const chosen = open[space];
  const project = projects.find((d) => d.id === chosen?.project) ?? projects[0];
  const id = chosen && chosen.project === project?.id ? chosen.id : null;
  if (!project) return <main className="list office"><div className="top"><h1 ref={heading} tabIndex={-1}>Chats</h1><button type="button" className="plain" onClick={back}>Close</button></div><p className="lead">There is no project here yet.</p></main>;
  return (
    <main className="list chats" data-open={id !== null || undefined}>
      <Desk key={`${space}.${project.id}`} space={space} project={project} id={id} open={(next) => show(space, project.id, next)}>
        <div className="top"><h1 ref={heading} tabIndex={-1}>Chats</h1><button type="button" className="plain" onClick={back}>Close</button></div>
        <select className="field" aria-label="Project" value={project.id} onChange={(e) => show(space, e.target.value, null)}>{projects.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
      </Desk>
    </main>
  );
}

interface DeskProps { space: string; project: { id: string; name: string }; id: string | null; open: (id: string | null) => void; children: ReactNode }

function Desk({ space, project, id, open, children }: DeskProps) {
  const { chats, trouble, look } = useChatList(space, project.id);
  const [word, setWord] = useState('');
  const found = (chats ?? []).filter((c) => c.title.toLowerCase().includes(word.trim().toLowerCase()));
  const [here, away] = [found.filter((c) => !c.away), found.filter((c) => c.away)];
  const row = (c: ChatInfo): ReactNode => (
    <li key={c.id}><button type="button" aria-current={c.id === id || undefined} data-status={c.status ?? undefined} onClick={() => open(c.id)}>
      <b dir="auto">{c.title}</b>
      <span>{c.pinned && <em>Pinned</em>}{c.status && c.status !== 'ready' ? <em className="is">{STATUS[c.status]}</em> : ago(c.lastActiveAt)}{c.tool === 'opencode' && ' · OpenCode'}{c.repeats > 1 && ` · ran ${c.repeats} times`}</span>
    </button></li>
  );
  return (
    <>
      <nav aria-label="Chats of this project">
        {children}
        <button type="button" className="go" onClick={() => open(NEW)}>New chat or task</button>
        <button type="button" className="plain docs" aria-current={id === PAPERS || id?.startsWith(ONE_PAPER) || undefined} onClick={() => open(PAPERS)}>Documents</button>
        {(chats?.length ?? 0) > 6 && <input className="field" type="search" aria-label="Find a chat" placeholder="Find a chat" value={word} onChange={(e) => setWord(e.target.value)} />}
        {trouble && <p className="wrong" role="alert">{trouble}</p>}
        <div className="shelf">
          {chats === null ? !trouble && <p className="note" role="status">Looking for your chats…</p> : here.length ? <ul>{here.map(row)}</ul> : <p className="note">{word ? 'No chat with that name.' : 'No chats here yet.'}</p>}
          {away.length > 0 && <details><summary>Put away ({away.length})</summary><ul>{away.map(row)}</ul></details>}
        </div>
      </nav>
      {id === NEW ? <NewChat space={space} project={project} open={open} changed={look} />
        : id === PAPERS ? <Papers space={space} project={project} open={open} />
        : id?.startsWith(ONE_PAPER) ? <OnePaper key={id} space={space} id={id.slice(ONE_PAPER.length)} open={open} />
        : id ? <Talk key={id} space={space} project={project.id} id={id} open={open} changed={look} />
          : <div className="talk-page empty"><p>Pick a chat to go on with it, or start something new.</p></div>}
    </>
  );
}
