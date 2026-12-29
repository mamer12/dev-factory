import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChatMode, Skill, Toolbox } from '../../../shared/types.ts';
import type { ChatTool } from '../../../shared/tools.ts';
import { useDesk } from '../chats.ts';
import { findSkills } from '../skills.ts';

const MAX_MESSAGE = 12_000;
const MODES: Readonly<Record<ChatMode, string>> = { look: 'Only look', ask: 'Ask me first', edit: 'May edit files' };
const MODE_ABOUT: Readonly<Record<ChatMode, string>> = {
  look: 'It can read files and search the web. It cannot change anything or run commands.',
  ask: 'It asks before it changes a file or runs a command. What you already allowed in Claude Code runs without asking.',
  edit: 'It changes, moves and deletes files in this project without asking. It asks before other commands. What you already allowed in Claude Code runs without asking.',
};
/** OpenCode is given these rules by Dev Factory, whatever you allowed in it before. */
const OPEN_ABOUT: Readonly<Record<ChatMode, string>> = {
  look: MODE_ABOUT.look,
  ask: 'It reads files in this project by itself. It asks before it changes a file, runs a command or opens a web page.',
  edit: 'It changes ordinary files in this folder without asking. It asks before it runs a command, opens a web page or touches anything else.',
};
const aboutOf = (tool: ChatTool): Readonly<Record<ChatMode, string>> => (tool === 'opencode' ? OPEN_ABOUT : MODE_ABOUT);

interface Props { draft: string; label: string; placeholder: string; /** Null while they are looked up, left out where there are none. */ skills?: readonly Skill[] | null; send: (text: string) => Promise<boolean>; button: string; blocked?: boolean; children?: ReactNode }

/** Where you write. A slash at the start brings up the skills. */
export function Composer({ draft, label, placeholder, skills, send, button, blocked = false, children }: Props) {
  const { drafts, write } = useDesk();
  const text = drafts[draft] ?? '';
  const [at, setAt] = useState(0);
  const [isShut, setShut] = useState(false);
  const [isSending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useId();
  const typed = /^\/([\w:.-]*)$/.exec(text)?.[1];
  const found = useMemo(() => (typed === undefined || !skills ? [] : findSkills(skills, typed)), [typed, skills]);
  const isOpen = typed !== undefined && !isShut && skills !== undefined;
  const active = Math.min(at, found.length - 1);
  useEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(220, el.scrollHeight + 3)}px`; } }, [text]);
  useEffect(() => { if (isOpen) document.getElementById(`${list}${active}`)?.scrollIntoView({ block: 'nearest' }); }, [isOpen, active, list]);

  const type = (value: string): void => { write(draft, value); setAt(0); setShut(false); };
  const pick = (skill: Skill): void => { type(`/${skill.name} `); box.current?.focus(); };
  const go = async (): Promise<void> => {
    const message = text.trim();
    if (!message || blocked || isSending) return;
    setSending(true);
    if (await send(message)) write(draft, '');
    setSending(false);
    box.current?.focus();
  };
  const key = (e: KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return;
    if (isOpen && found.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((active + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length); return; }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); pick(found[active]!); return; }
    }
    if (isOpen && e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopPropagation(); setShut(true); return; }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void go(); }
  };
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      {isOpen && (
        <div className="skills">
          {skills === null ? <p role="status">Looking up your skills…</p> : found.length === 0 ? <p role="status">No skill with that name.</p> : (
            <ul id={list} role="listbox" aria-label="Skills">
              {found.map((s, i) => (
                <li key={s.name} id={`${list}${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => { e.preventDefault(); pick(s); }}>
                  <b>/{s.name}{s.hint && <span> {s.hint}</span>}</b><span dir="auto">{s.about}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <textarea ref={box} className="field" rows={2} maxLength={MAX_MESSAGE} aria-label={label} placeholder={placeholder} value={text} dir="auto"
        aria-controls={isOpen ? list : undefined} aria-activedescendant={isOpen && found.length > 0 ? `${list}${active}` : undefined}
        onChange={(e) => type(e.target.value)} onKeyDown={key} />
      <div className="tools">
        {skills !== undefined && <button type="button" className="plain" onClick={() => { type(text.startsWith('/') ? text : `/${text}`); box.current?.focus(); }}>Skills</button>}
        {children}
        <button type="submit" className="go" aria-disabled={!text.trim() || blocked || isSending}>{isSending ? 'Sending…' : button}</button>
      </div>
    </form>
  );
}

export const Mode = ({ mode, setMode, tool = 'claude-code', isLead = false }: { mode: ChatMode; setMode: (m: ChatMode) => void; tool?: ChatTool; /** Who may only look cannot hand out work. */ isLead?: boolean }) => (
  <select className="field" aria-label="What it may do" title={aboutOf(tool)[mode]} value={mode} onChange={(e) => setMode(e.target.value as ChatMode)}>{(Object.keys(MODES) as ChatMode[]).filter((m) => !(isLead && m === 'look')).map((m) => <option key={m} value={m}>{MODES[m]}</option>)}</select>
);
/** How free it is, and which model answers. */
export function Freedom({ mode, setMode, model, setModel, models, usual, isLead }: { isLead?: boolean; mode: ChatMode; setMode: (m: ChatMode) => void; model: string | null; setModel: (m: string | null) => void; models: Toolbox['models']; usual: string }) {
  return (
    <>
      <Mode mode={mode} setMode={setMode} isLead={isLead ?? false} />
      <select className="field" aria-label="Model" value={model ?? ''} onChange={(e) => setModel(e.target.value || null)}><option value="">{usual}</option>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
    </>
  );
}
export const ModeNote = ({ mode, tool = 'claude-code' }: { mode: ChatMode; tool?: ChatTool }) => <p className="note">{aboutOf(tool)[mode]}</p>;
