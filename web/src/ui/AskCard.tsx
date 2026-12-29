import { useState } from 'react';
import type { ChatAsk } from '../../../shared/types.ts';

interface Props { ask: ChatAsk; reply: (how: 'once' | 'always' | 'no', answers?: Record<string, string>) => Promise<void> }

/** More than fits in the box without scrolling. */
const isLong = (text: string): boolean => text.length > 1200 || text.split('\n').length > 14;

/** The agent waits for you. Shows exactly what would happen before you say yes. */
export function AskCard({ ask, reply }: Props) {
  const [isSent, setSent] = useState(false);
  const say = async (how: 'once' | 'always' | 'no', answers?: Record<string, string>): Promise<void> => { if (isSent) return; setSent(true); await reply(how, answers); setSent(false); };
  return (
    <section className="ask-card" aria-label="Waiting for you">
      <h3 dir="auto">{ask.title}</h3>
      {ask.kind === 'questions' ? <Questions ask={ask} isSent={isSent} say={say} /> : (
        <>
          {isLong(ask.detail) && <p><b>This is long. Read to the end before you decide.</b></p>}
          <pre tabIndex={0} dir="ltr">{ask.detail}</pre>
          <div className="actions">
            <button type="button" className="main" disabled={isSent} onClick={() => void say('once')}>Allow once</button>
            <button type="button" disabled={isSent} onClick={() => void say('no')}>No</button>
          </div>
          {ask.always !== null && (
            <details><summary>Stop asking about this</summary>
              <p>Until this chat closes, it may do this without asking:</p>
              <pre tabIndex={0} dir="ltr">{ask.always}</pre>
              <div className="actions"><button type="button" disabled={isSent} onClick={() => void say('always')}>Allow for this chat</button></div>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function Questions({ ask, isSent, say }: { ask: ChatAsk; isSent: boolean; say: (how: 'once' | 'no', answers?: Record<string, string>) => Promise<void> }) {
  const [picked, setPicked] = useState<Readonly<Record<string, readonly string[]>>>({});
  const [own, setOwn] = useState<Readonly<Record<string, string>>>({});
  const answers = Object.fromEntries(ask.questions.map(({ question }) => [question, [...(picked[question] ?? []), ...(own[question]?.trim() ? [own[question].trim()] : [])].join(', ')]));
  const isDone = Object.values(answers).every(Boolean);
  const toggle = (question: string, label: string, many: boolean): void => {
    const now = picked[question] ?? [];
    setPicked({ ...picked, [question]: many ? (now.includes(label) ? now.filter((l) => l !== label) : [...now, label]) : [label] });
    if (!many) setOwn({ ...own, [question]: '' });
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (isDone) void say('once', answers); }}>
      {ask.questions.map(({ question, many, options }) => (
        <fieldset key={question}>
          <legend dir="auto">{question}</legend>
          {options.map((o) => (
            <label key={o.label}><input type={many ? 'checkbox' : 'radio'} name={`${ask.id}${question}`} checked={(picked[question] ?? []).includes(o.label)} onChange={() => toggle(question, o.label, many)} /><span dir="auto"><b>{o.label}</b>{o.about}</span></label>
          ))}
          <input className="field" aria-label={`Your own answer to: ${question}`} placeholder="Something else" maxLength={1000} value={own[question] ?? ''} onChange={(e) => { setOwn({ ...own, [question]: e.target.value }); if (!many && e.target.value) setPicked({ ...picked, [question]: [] }); }} />
        </fieldset>
      ))}
      <div className="actions"><button type="submit" className="main" disabled={!isDone || isSent}>Answer</button><button type="button" disabled={isSent} onClick={() => void say('no')}>Skip</button></div>
    </form>
  );
}
