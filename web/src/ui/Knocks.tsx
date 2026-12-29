import { useEffect, useRef, useState } from 'react';
import type { Waiting } from '../../../shared/types.ts';
import { said } from '../api.ts';
import { answer, noted, openChat, useDesk, useTalk } from '../chats.ts';
import { useStore } from '../store.ts';
import { useKnocks, useWaiting } from '../waiting.ts';
import { AskCard } from './AskCard.tsx';

const MOST = 3;
const SAYS: Readonly<Record<Waiting['kind'], string>> = { questions: 'has a question for you', permission: 'needs your yes or no', stopped: 'stopped before it was done' };

/** Someone needs a yes or an answer, wherever you are in the city. What it is about stays closed until you look. */
export function Knocks() {
  const { space, snapshot, focus } = useStore();
  useKnocks(snapshot ? space : '');
  const { list, space: from } = useWaiting();
  const open = useDesk((s) => s.open[space]?.id);
  const inFront = focus.level === 'place' && focus.id === 'chats' ? open : null;
  const waiting = from === space ? list.filter((w) => w.id !== inFront) : [];
  const told = useRef(new Set<string>());
  useEffect(() => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    for (const { id, askId, kind } of waiting) {
      if (told.current.has(askId)) continue;
      told.current.add(askId);
      if (document.hidden) new Notification(kind === 'stopped' ? 'Someone on your team stopped too early' : 'Someone on your team needs an answer', { tag: id });
    }
  }, [waiting]);
  if (waiting.length === 0) return null;
  return (
    <div className="knocks" role="status">
      {waiting.slice(0, MOST).map((w) => <Knock key={w.askId} space={space} waiting={w} where={snapshot?.departments.find((d) => d.id === w.projectId)?.name ?? ''} />)}
      {waiting.length > MOST && <p className="small">And {waiting.length - MOST} more</p>}
    </div>
  );
}

function Knock({ space, waiting: { id, askId, projectId, title, kind }, where }: { space: string; waiting: Waiting; where: string }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <section data-kind={kind}>
      <div className="knock">
        <div><b dir="auto">{title}</b><span className="small">{SAYS[kind]}{where && `, ${where}`}</span></div>
        <div className="actions">
          <button type="button" className={isOpen ? 'plain' : 'main'} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>{isOpen ? 'Close' : 'Look'}</button>
          <button type="button" className="plain" onClick={() => openChat(projectId, id)}>Open chat</button>
        </div>
      </div>
      {isOpen && (kind === 'stopped' ? <Why space={space} id={id} /> : <Inside space={space} id={id} askId={askId} />)}
    </section>
  );
}

/** Why it stopped, read from the chat itself. Closing the matter changes nothing in the chat. */
function Why({ space, id }: { space: string; id: string }) {
  const { talk, trouble: lost } = useTalk(space, id);
  const [trouble, setTrouble] = useState('');
  if (!talk) return <p className={lost ? 'wrong' : 'note'}>{lost || 'One moment…'}</p>;
  const done = async (): Promise<void> => { try { await noted(space, id); } catch (error) { setTrouble(said(error)); } };
  return (
    <div className="why">
      <p>{talk.run?.trouble || 'It went on since then.'}</p>
      <div className="actions"><button type="button" className="plain" onClick={() => void done()}>Leave it like this</button></div>
      {trouble && <p className="wrong" role="alert">{trouble}</p>}
    </div>
  );
}

/** Reads the question from the chat itself, so you never answer an old one. */
function Inside({ space, id, askId }: { space: string; id: string; askId: string }) {
  const { talk, trouble: lost } = useTalk(space, id);
  const [trouble, setTrouble] = useState('');
  const ask = talk?.run?.ask;
  if (!talk) return <p className={lost ? 'wrong' : 'note'}>{lost || 'One moment…'}</p>;
  if (ask?.id !== askId) return <p className="note">This is answered already.</p>;
  return (
    <>
      <AskCard key={askId} ask={ask} reply={async (how, answers) => { try { await answer(space, id, askId, how, answers); } catch (error) { setTrouble(said(error)); } }} />
      {trouble && <p className="wrong" role="alert">{trouble}</p>}
    </>
  );
}
