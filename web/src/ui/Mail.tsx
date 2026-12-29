import { useEffect, useState } from 'react';
import type { Mail as Message, MailReport, MailRoom } from '../../../shared/types.ts';
import { said } from '../api.ts';
import { prepareChat } from '../chats.ts';
import { taskFrom } from '../drafts.ts';
import { chooseMail, markSeen, useMail } from '../mail.ts';
import { useStore } from '../store.ts';
import { useFocusTrip } from './focus.ts';
import { Markdown } from './Markdown.tsx';
import { ago } from './words.ts';

const CONTROL_CENTER = 'http://127.0.0.1:4747';
const SOURCES: Readonly<Record<string, string>> = { teams: 'Teams', slack: 'Slack', email: 'Email', manual: 'Your own note' };
const FIRST = 20;
const LONGEST_LINE = 160;

/** Messages people sent you and your daily reports. Off until you switch it on for this space. */
export function Mail() {
  const { focus, space, spaces, back } = useStore();
  const isHere = focus.level === 'place' && focus.id === 'mail';
  const heading = useFocusTrip(isHere ? 'mail' : null);
  const { room, trouble, space: from } = useMail();
  const messages = room?.messages;
  useEffect(() => { if (isHere && messages && from === space) markSeen(space, messages); }, [isHere, messages, from, space]);
  if (!isHere) return null;
  const name = spaces.find((s) => s.id === space)?.name ?? 'this space';
  return (
    <main className="list office mail">
      <div className="top"><h1 ref={heading} tabIndex={-1}>Messages</h1><button type="button" className="plain" onClick={back}>Close</button></div>
      {trouble && <p className="wrong" role="alert">{trouble}</p>}
      {!room || from !== space ? !trouble && <p className="lead" role="status">Looking for your messages…</p>
        : !room.isFound ? <p className="lead">This room shows what the app Control Center collects from Teams, Slack and email. It was not found on this computer.</p>
          : room.isOn ? <Open space={space} room={room} /> : <Shut space={space} name={name} />}
    </main>
  );
}

function Switch({ space, isOn, children }: { space: string; isOn: boolean; children: string }) {
  const [trouble, setTrouble] = useState('');
  const go = (): void => { setTrouble(''); chooseMail(space, isOn).catch((error: unknown) => setTrouble(said(error))); };
  return <><button type="button" className={isOn ? 'go' : 'plain'} onClick={go}>{children}</button>{trouble && <p className="wrong" role="alert">{trouble}</p>}</>;
}

const Shut = ({ space, name }: { space: string; name: string }) => (
  <>
    <p className="lead">Control Center on this computer already collects your messages and writes a morning and an evening report. They can be shown here too.</p>
    <p className="lead">They are only read. Nothing is answered, changed or sent anywhere. They may be about work, so you choose for each space. This is “{name}”.</p>
    <Switch space={space} isOn>Show them here</Switch>
  </>
);

function Open({ space, room }: { space: string; room: MailRoom }) {
  const [all, setAll] = useState(false);
  const [most, setMost] = useState(FIRST);
  const needed = room.messages.filter((m) => m.needsYou);
  const shown = all ? room.messages : needed;
  const [latest, ...earlier] = room.reports;
  const pick = (next: boolean) => (): void => { setAll(next); setMost(FIRST); };
  return (
    <>
      {room.trouble && <p className="wrong" role="alert">{room.trouble}</p>}
      {latest && <section className="report"><h2>{titleOf(latest)}</h2><Markdown text={latest.text} isStrange /></section>}
      {earlier.length > 0 && <details className="earlier"><summary>Earlier reports ({earlier.length})</summary>{earlier.map((r) => <details key={r.id}><summary>{titleOf(r)}</summary><Markdown text={r.text} isStrange /></details>)}</details>}
      <div className="works-with" role="group" aria-label="Which messages">
        <button type="button" aria-pressed={!all} onClick={pick(false)}>Needs you ({needed.length})</button>
        <button type="button" aria-pressed={all} onClick={pick(true)}>Everything ({room.messages.length})</button>
      </div>
      {shown.length === 0 ? <p className="lead">{room.trouble ? '' : 'Nothing from the last two weeks. Enjoy the quiet.'}</p> : <ul className="letters">{shown.slice(0, most).map((m) => <Letter key={m.id} space={space} message={m} />)}</ul>}
      {shown.length > most && <button type="button" className="plain" onClick={() => setMost(most + FIRST)}>Show more</button>}
      <div className="foot"><a href={CONTROL_CENTER} target="_blank" rel="noopener noreferrer">Answer in Control Center</a><Switch space={space} isOn={false}>Stop showing them here</Switch></div>
    </>
  );
}

function titleOf({ day, kind }: MailReport): string {
  const at = new Date(`${day}T12:00:00`);
  const when = Number.isNaN(at.getTime()) ? day : at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return `${kind ? `${kind[0]!.toUpperCase()}${kind.slice(1)} report` : 'Report'}, ${when}`;
}

const firstLine = (text: string): string => { const line = text.split('\n', 1)[0]!; return line.length > LONGEST_LINE ? `${line.slice(0, LONGEST_LINE)}…` : line; };

function Letter({ space, message: m }: { space: string; message: Message }) {
  const projects = useStore((s) => s.snapshot?.departments) ?? [];
  const [chosen, setChosen] = useState('');
  const project = projects.find((p) => p.id === chosen) ?? projects[0];
  return (
    <li>
      <details>
        <summary><b><bdi>{m.who}</bdi></b><span className="from">{SOURCES[m.source] ?? m.source}{m.chat && <> · <bdi>{m.chat}</bdi></>} · {ago(m.at)}</span><span dir="auto" className="gist">{m.summary || firstLine(m.text)}</span></summary>
        <p className="whole" dir="auto">{m.text}</p>
        {project && (
          <div className="pass-on">
            <label>Project<select className="field" value={project.id} onChange={(e) => setChosen(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <button type="button" className="plain" onClick={() => prepareChat(space, project.id, taskFrom(m))}>Prepare a task</button>
            <p className="note">Opens a new chat with {m.task ? <>the suggestion “<bdi>{m.task}</bdi>”</> : 'a first line'} filled in. The message itself is not copied, and nothing is sent until you press Start.</p>
          </div>
        )}
      </details>
    </li>
  );
}
