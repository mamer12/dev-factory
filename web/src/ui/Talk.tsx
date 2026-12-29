import { memo, useEffect, useRef, useState } from 'react';
import { withoutBrief } from '../../../shared/goal.ts';
import { withoutPaths } from '../../../shared/text.ts';
import type { ChatLine, ChatMode } from '../../../shared/types.ts';
import { said } from '../api.ts';
import { answer, keep, say, stop, useTalk, useToolbox } from '../chats.ts';
import { HandOver } from './Papers.tsx';
import { Meter } from './Meter.tsx';
import { AskCard } from './AskCard.tsx';
import { Composer, Freedom, Mode, ModeNote } from './Composer.tsx';
import { toolName } from '../../../shared/tools.ts';
import { Markdown } from './Markdown.tsx';

/** Closer to the end than this, new words keep it at the end. */
const NEAR_END = 90;
const LONGEST_TITLE = 80;

const Said = memo(({ who, text }: Pick<ChatLine, 'who' | 'text'>) => (
  who === 'did' ? <p className="did" dir="auto">{text}</p> : who === 'you' ? <p className="mine" dir="auto">{withoutPaths(withoutBrief(text))}</p> : <Markdown text={text} />
));

interface Props { space: string; project: string; id: string; open: (id: string | null) => void; changed: () => void }

export function Talk({ space, project, id, open, changed }: Props) {
  const { talk, trouble: lost } = useTalk(space, id);
  const isOpenCode = talk?.info.tool === 'opencode';
  const { box } = useToolbox(space, talk && !isOpenCode ? project : '', null);
  const [trouble, setTrouble] = useState('');
  const [mode, setMode] = useState<ChatMode | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [papers, setPapers] = useState<readonly string[]>([]);
  const [isFine, setFine] = useState(false);
  const [isNaming, setNaming] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true);
  const status = talk?.run?.status;
  useEffect(() => { const el = scroll.current; if (el && isAtEnd.current) el.scrollTop = el.scrollHeight; }, [talk]);
  useEffect(() => { if (status) changed(); }, [status, changed]);

  const act = async (what: () => Promise<unknown>): Promise<boolean> => {
    setTrouble('');
    try { await what(); return true; } catch (error) { setTrouble(said(error)); return false; }
  };
  if (!talk) {
    return (
      <div className="talk-page">
        <header><button type="button" className="plain back" onClick={() => open(null)}>All chats</button></header>
        <div className="said"><div>{lost ? <p className="wrong" role="alert">{lost}</p> : <p className="note" role="status">Opening the chat…</p>}</div></div>
      </div>
    );
  }
  const { info, run, base, isCut } = talk;
  const now = mode ?? run?.mode ?? 'ask';
  const isBusy = status === 'working' || status === 'asking';
  const send = (text: string): Promise<boolean> => act(async () => {
    isAtEnd.current = true;
    const { id: next } = await say(space, id, text, now, model, papers, isFine);
    setPapers([]);
    changed();
    if (next !== id) open(next);
  });
  const note = (what: { title?: string; pinned?: boolean; away?: boolean }): Promise<boolean> => act(async () => { await keep(space, id, what); changed(); });
  return (
    <div className="talk-page">
      <header>
        <button type="button" className="plain back" onClick={() => open(null)}>All chats</button>
        {isNaming ? <Naming title={info.title} save={(title) => { setNaming(false); if (title !== info.title) void note({ title }); }} /> : <h2 dir="auto">{info.title}</h2>}
        <div className="actions">
          <button type="button" className="plain" onClick={() => setNaming(!isNaming)}>{isNaming ? 'Cancel' : 'Rename'}</button>
          <button type="button" className="plain" aria-pressed={info.pinned} onClick={() => void note({ pinned: !info.pinned })}>{info.pinned ? 'Unpin' : 'Pin'}</button>
          <button type="button" className="plain" onClick={() => void note({ away: !info.away })}>{info.away ? 'Bring back' : 'Put away'}</button>
        </div>
      </header>
      <div className="said" ref={scroll} tabIndex={0} role="log" aria-label="Conversation" onScroll={(e) => { const el = e.currentTarget; isAtEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END; }}>
        <div>
          {isCut && <p className="note">This is the last part of a long chat. {isOpenCode ? 'OpenCode' : 'Claude'} still knows the rest.</p>}
          {[...base, ...(run?.lines ?? [])].map((l) => <Said key={l.id} who={l.who} text={l.text} />)}
          {status === 'working' && <p className="did"><span className="dots" aria-label="Working"><i /><i /><i /></span>{run && run.helpers.length > 0 && <span className="at-it">{run.helpers.join(', ')}</span>}</p>}
          {status !== 'working' && run !== null && run.leftRunning > 0 && <p className="did">Something it started is still running.</p>}
          {run?.ask && <AskCard key={run.ask.id} ask={run.ask} reply={async (how, answers) => { await act(() => answer(space, id, run.ask!.id, how, answers)); }} />}
        </div>
      </div>
      <footer>
        {run && run.memoryPercent !== null && <div className="chat-meter"><Meter name="Memory of this chat" percent={run.memoryPercent} />{run.costUsd > 0 && <span>{isOpenCode ? `About $${run.costUsd.toFixed(2)} so far, billed by ${info.company ?? 'the company'}` : `About $${run.costUsd.toFixed(2)} of your plan so far`}</span>}</div>}
        {(trouble || lost || run?.trouble) && <p className="wrong" role="alert">{trouble || lost || run?.trouble}</p>}
        {info.elsewhere && <p className="note">{isOpenCode ? 'It is working in OpenCode right now. You can go on here when it is done.' : 'This chat is open in another program. Your message goes on in a copy, and the original stays as it is.'}</p>}
        {info.needsYes && !info.elsewhere && (
          <label className="trust"><input type="checkbox" checked={isFine} onChange={(e) => setFine(e.target.checked)} /><span><b>It is fine that {info.company ?? 'its company'} gets to see this project</b>Goes on in {toolName(info.tool)} with {info.model}. What you write and the files it reads go there.</span></label>
        )}
        <Composer draft={`${space}.${id}`} label="Your message" placeholder={isBusy ? 'Add something while it works…' : isOpenCode ? 'Write a message' : 'Write a message, or / for a skill'} skills={isOpenCode ? undefined : box?.skills ?? null} send={send} button="Send" blocked={isOpenCode && (info.elsewhere || (info.needsYes === true && !isFine))}>
          {isOpenCode ? <Mode mode={now} setMode={setMode} tool="opencode" /> : (
            <>
              <HandOver space={space} project={info.projectId} picked={papers} pick={setPapers} />
              <Freedom mode={now} setMode={setMode} model={model} setModel={setModel} models={box?.models ?? []} usual="Same model" />
            </>
          )}
          {(isBusy || (run?.leftRunning ?? 0) > 0) && <button type="button" className="plain stop" onClick={() => void act(() => stop(space, id))}>Stop</button>}
        </Composer>
        <ModeNote mode={now} tool={info.tool} />
      </footer>
    </div>
  );
}

function Naming({ title, save }: { title: string; save: (title: string) => void }) {
  const [name, setName] = useState(title);
  return <form className="naming-chat" onSubmit={(e) => { e.preventDefault(); save(name.trim()); }}><input className="field" aria-label="Name of this chat" autoFocus maxLength={LONGEST_TITLE} value={name} onChange={(e) => setName(e.target.value)} /><button type="submit" className="go">Save</button></form>;
}
