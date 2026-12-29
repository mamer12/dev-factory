import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toolName } from '../../../shared/tools.ts';
import type { Agent } from '../../../shared/types.ts';
import { openChat } from '../chats.ts';
import { openers } from '../history.ts';
import { askAgent, findAgent, useStore } from '../store.ts';
import { useFocusTrip } from './focus.ts';
import { History } from './History.tsx';
import { PersonNaming } from './Naming.tsx';
import { ago, LEVEL_TEXT, STATE_TEXT } from './words.ts';


export function Panel() {
  const { snapshot, focus, set, back } = useStore();
  const heading = useFocusTrip(focus.level === 'person' ? focus.id : null);
  const found = focus.level === 'person' ? findAgent(snapshot, focus.id) : null;
  if (focus.level !== 'person') return null;
  if (!found) {
    return snapshot && <aside className="panel"><button type="button" className="close" onClick={back}>Close</button><p>This agent has gone home.</p></aside>;
  }
  const { agent, department } = found;
  const boss = department.agents.find((a) => a.id === agent.assignedBy);
  const helpers = department.agents.filter((a) => a.assignedBy === agent.id);
  // Chats of OpenCode can go on here too. The other tools can only be watched.
  const hasChat = agent.reach !== 'none' || agent.tool === toolName('opencode');
  const visit = (a: Agent): void => set({ focus: { level: 'person', id: a.id, departmentId: department.id } });
  return (
    <aside className="panel" aria-label={agent.name} key={agent.id}>
      <button type="button" className="close" onClick={back}>Close</button>
      <h2 ref={heading} tabIndex={-1}>{agent.name}</h2>
      <p className="who">{LEVEL_TEXT[agent.level]}{agent.role && agent.role !== 'Lead' && <span>{agent.role}</span>}<span>{agent.model || 'Model unknown'}</span>{agent.tool && <span>{agent.tool}</span>}</p>
      <p className="state" data-state={agent.state}><i aria-hidden="true" />{STATE_TEXT[agent.state]}<time>{agent.state === 'working' ? agent.activity : ago(agent.lastActiveAt)}</time></p>
      <p className="doing" dir="auto">{agent.doing}</p>
      {agent.reach === 'copy' && agent.memoryTokens !== null && <p className="small">Has about {Math.max(1, Math.round(agent.memoryTokens / 1000))}k tokens in mind</p>}
      {agent.repeats > 1 && <p className="small">This job ran {agent.repeats} times this week. You are looking at the latest run.</p>}
      {(boss || helpers.length > 0) && (
        <dl>
          {boss && <><dt>Works for</dt><dd><Person agent={boss} visit={visit} /></dd></>}
          {helpers.length > 0 && <><dt>{helpers.length === 1 ? 'Helper' : 'Team'}</dt><dd>{helpers.map((h) => <Person key={h.id} agent={h} visit={visit} />)}</dd></>}
        </dl>
      )}
      {hasChat && <button type="button" className="plain to-chat" onClick={() => openChat(department.id, topOf(agent, department.agents).id)}>{agent.assignedBy ? `Open the chat of ${topOf(agent, department.agents).name}, who leads this` : 'Open the chat, give work'}</button>}
      <PersonNaming agent={agent} />
      <History agent={agent} department={department} />
      {agent.reach === 'none' ? <p className="small">{agent.name} works in {agent.tool}. {hasChat ? 'Open the chat to read it, and to go on when the work is done.' : `You can watch here, and talk to them in ${agent.tool}.`}</p> : <Ask agent={agent} boss={topOf(agent, department.agents)} />}
    </aside>
  );
}

function Person({ agent, visit }: { agent: Agent; visit: (a: Agent) => void }) {
  return <button type="button" className="person" data-state={agent.state} onClick={() => visit(agent)}><i aria-hidden="true" />{agent.name}<span>{agent.model}</span></button>;
}

function topOf(agent: Agent, all: readonly Agent[]): Agent {
  let at = agent;
  for (let i = 0; i < 10 && at.assignedBy; i++) at = all.find((a) => a.id === at.assignedBy) ?? at;
  return at;
}

function Ask({ agent, boss }: { agent: Agent; boss: Agent }) {
  const { talks, asking } = useStore();
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const lines = talks[agent.id] ?? [];
  const busy = asking !== null;
  useEffect(() => { if (lines.length) end.current?.scrollIntoView({ block: 'nearest' }); }, [lines]);
  const send = (e: FormEvent): void => {
    e.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    setText('');
    void askAgent(agent, question);
  };
  const direct = agent.reach === 'copy';
  return (
    <section className="ask">
      {lines.length > 0 && (
        <div className="talk" aria-live="polite" aria-busy={asking === agent.id}>
          {lines.map((l, i) => (
            <div key={i} className={`line ${l.from} ${l.bad ? 'bad' : ''}`}>
              {l.from === 'them' && <b>{l.who}</b>}
              <p dir="auto">{l.text || <span className="dots" aria-label="Thinking"><i /><i /><i /></span>}</p>
              {l.note && <small>{l.note}</small>}
            </div>
          ))}
          <div ref={end} />
        </div>
      )}
      {!lines.length && !text && <div className="openers" role="group" aria-label="Ways to begin">{openers(agent.state).map((o) => <button key={o} type="button" onClick={() => { setText(o); box.current?.focus(); }}>{o}</button>)}</div>}
      <form onSubmit={send}>
        <label htmlFor="question">{direct ? `Ask ${agent.name}` : `Ask about ${agent.name}`}</label>
        <textarea ref={box} id="question" rows={2} maxLength={2000} value={text} placeholder="How is it going?" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
        <button type="submit" disabled={!text.trim() || busy}>{busy ? 'Waiting for an answer' : 'Send'}</button>
      </form>
      <p className="small">
        {`A copy of ${direct ? agent.name : boss.name} answers. The real one keeps working.`}
        {lines.length === 0 && boss.memoryTokens !== null && ` Reads about ${Math.round((direct ? agent.memoryTokens ?? 0 : boss.memoryTokens) / 1000)}k tokens of memory first.`}
      </p>
    </section>
  );
}
