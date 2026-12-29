import { useState } from 'react';
import { EVERYONE } from '../../../shared/goal.ts';
import type { ChatMode, RoutineDraft } from '../../../shared/types.ts';
import { nextTime, sayTime, sayWhen, type When } from '../../../shared/when.ts';
import { said } from '../api.ts';
import { useToolbox } from '../chats.ts';
import { savePlan } from '../routines.ts';
import { findSkills } from '../skills.ts';
import { Freedom, ModeNote } from './Composer.tsx';
import { TeamGoal } from './TeamGoal.tsx';

interface Props { space: string; id: string | null; start: Partial<RoutineDraft>; projects: readonly { id: string; name: string }[]; close: () => void }

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = [1, 2, 3, 4, 6, 8, 12, 24];
const LIMITS = [0.5, 2, 5, 10];
const TEAM_LIMIT = 5;
const SKILLS_SHOWN = 6;
const HOUR = 3_600_000;

/** What a date field wants: this computer's own time, without a zone. */
const local = (at: number): string => { const d = new Date(at); return new Date(at - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const FRESH: Readonly<Record<When['type'], () => When>> = {
  days: () => ({ type: 'days', days: [0, 1, 2, 3, 4], time: '09:00' }), hours: () => ({ type: 'hours', every: 4 }), once: () => ({ type: 'once', at: Math.ceil((Date.now() + HOUR) / HOUR) * HOUR }),
};
const KINDS: readonly [When['type'], string][] = [['days', 'On set days'], ['hours', 'Every few hours'], ['once', 'Once']];

export function RoutineForm({ space, id, start, projects, close }: Props) {
  const isReminder = start.work === null;
  const [title, setTitle] = useState(start.title ?? '');
  const [text, setText] = useState(start.text ?? '');
  const [when, setWhen] = useState<When>(start.when ?? FRESH[isReminder ? 'once' : 'days']());
  const [projectId, setProject] = useState(start.projectId ?? projects[0]?.id ?? '');
  const [folderId, setFolder] = useState<string | null>(start.work?.folderId ?? null);
  const [agent, setAgent] = useState<string | null>(start.work?.agent ?? null);
  const [model, setModel] = useState<string | null>(start.work?.model ?? null);
  const [chosenMode, setMode] = useState<ChatMode>(start.work?.mode ?? 'look');
  const [chosenTeam, setTeam] = useState<readonly string[] | null>(start.work?.team ?? null);
  const { box, trouble: noBox } = useToolbox(space, isReminder ? '' : projectId, folderId);
  /** Only those who are in this folder. */
  const team = chosenTeam && box ? chosenTeam.filter((m) => box.agents.some((a) => a.name === m)) : chosenTeam;
  // Who may only look cannot hand out work.
  const mode = team && chosenMode === 'look' ? 'ask' : chosenMode;
  const who = (name: string): void => {
    if (name === EVERYONE && !team) setStop(TEAM_LIMIT);
    if (name !== EVERYONE && team) setStop(LIMITS[1]!);
    setTeam(name === EVERYONE ? [] : null);
    setAgent(name === EVERYONE ? null : name || null);
  };
  const [stopAtUsd, setStop] = useState(start.work?.stopAtUsd ?? 2);
  const [trusted, setTrusted] = useState(start.work?.isTrusted ? start.work.folderId : '');
  const [trouble, setTrouble] = useState('');
  const [isSaving, setSaving] = useState(false);
  const folder = box?.folders.find((f) => f.id === folderId) ?? box?.folders[0];
  const isTrusted = folder !== undefined && (folder.isKnown || trusted === folder.id);
  const slash = /^\/([\w:.-]*)$/.exec(text)?.[1];
  const skills = isReminder || slash === undefined || !box ? [] : findSkills(box.skills, slash).slice(0, SKILLS_SHOWN);
  const next = when.type === 'days' && when.days.length === 0 ? null : nextTime(when, Date.now());
  const isReady = title.trim() !== '' && next !== null && (isReminder || (text.trim() !== '' && isTrusted && (!team || box !== null)));

  const save = async (): Promise<void> => {
    if (!isReady || isSaving) return;
    setSaving(true);
    setTrouble('');
    try {
      const work = isReminder ? null : { folderId: folder!.id, isTrusted: trusted === folder!.id, agent, model, mode, stopAtUsd, ...(team && { team: [...team] }) };
      await savePlan(space, id, { title, text, when, projectId: isReminder ? null : projectId, work });
      close();
    } catch (error) { setTrouble(said(error)); setSaving(false); }
  };
  return (
    <form className="routine new-chat" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="said">
        <label>{isReminder ? 'Remind me to' : 'Name'}<input className="field" autoFocus maxLength={80} placeholder={isReminder ? 'Call the supplier' : 'Morning summary'} value={title} onChange={(e) => setTitle(e.target.value)} dir="auto" /></label>
        <label>{isReminder ? 'Note' : 'What should be done'}<textarea className="field" rows={isReminder ? 2 : 4} maxLength={12_000} placeholder={isReminder ? 'Anything you want to remember with it' : 'Say it as you would to a colleague. / for a skill'} value={text} onChange={(e) => setText(e.target.value)} dir="auto" /></label>
        {skills.length > 0 && <div className="actions" role="group" aria-label="Skills">{skills.map((s) => <button key={s.name} type="button" className="plain" title={s.about} onClick={() => setText(`/${s.name} `)}>/{s.name}</button>)}</div>}

        <fieldset className="when"><legend>When</legend>
          <div className="choice">{KINDS.map(([type, name]) => <label key={type}><input type="radio" name="when" checked={when.type === type} onChange={() => setWhen(FRESH[type]())} />{name}</label>)}</div>
          {when.type === 'days' && (
            <div className="row">
              <div className="choice days">{DAYS.map((name, day) => <label key={name}><input type="checkbox" checked={when.days.includes(day)} onChange={(e) => setWhen({ ...when, days: e.target.checked ? [...when.days, day] : when.days.filter((d) => d !== day) })} />{name}</label>)}</div>
              <input className="field" type="time" aria-label="Time" required value={when.time} onChange={(e) => { if (e.target.value) setWhen({ ...when, time: e.target.value.slice(0, 5) }); }} />
            </div>
          )}
          {when.type === 'hours' && <select className="field" aria-label="How often" value={when.every} onChange={(e) => setWhen({ type: 'hours', every: Number(e.target.value) })}>{[...new Set([...HOURS, when.every])].map((n) => <option key={n} value={n}>{sayWhen({ type: 'hours', every: n })}</option>)}</select>}
          {when.type === 'once' && <input className="field" type="datetime-local" aria-label="Day and time" required value={local(when.at)} onChange={(e) => { const at = new Date(e.target.value).getTime(); if (at) setWhen({ type: 'once', at }); }} />}
          <p className="note" role="status">{next === null ? 'Choose a day and a time that is still to come.' : `${when.type === 'once' ? '' : `${sayWhen(when)}. `}Next ${sayTime(next)}.`}</p>
        </fieldset>

        {!isReminder && (
          <>
            <label>Project<select className="field" value={projectId} onChange={(e) => { setProject(e.target.value); setFolder(null); setAgent(null); if (team) setTeam([]); }}>{projects.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            {box && box.folders.length > 1 && <label>Folder<select className="field" value={folder?.id} onChange={(e) => setFolder(e.target.value)}>{box.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
            <label>Who does it<select className="field" value={team ? EVERYONE : agent ?? ''} onChange={(e) => who(e.target.value)}><option value="">Claude</option>{(team || (box && box.agents.length > 0)) && <option value={EVERYONE}>The whole team, for one goal</option>}{agent && !box?.agents.some((a) => a.name === agent) && <option value={agent}>{agent}</option>}{box?.agents.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}</select></label>
            {team && <TeamGoal helpers={box?.agents ?? []} job={{ members: team, stopAtUsd }} set={(job) => { setTeam(job.members); setStop(job.stopAtUsd); }} />}
            {folder && !folder.isKnown && <label className="trust"><input type="checkbox" checked={trusted === folder.id} onChange={(e) => setTrusted(e.target.checked ? folder.id : '')} /><span><b>I trust the folder “{folder.name}”</b>Claude has never worked here. Settings inside this folder could run programs on your computer.</span></label>}
            <div className="row freedom">
              <Freedom mode={mode} setMode={setMode} model={model} setModel={setModel} models={box?.models ?? []} usual="Usual model" isLead={team !== null} />
              {!team && <select className="field" aria-label="The most one run may use" value={stopAtUsd} onChange={(e) => setStop(Number(e.target.value))}>{LIMITS.map((n) => <option key={n} value={n}>Stop at ${n.toFixed(2)}</option>)}</select>}
            </div>
            <ModeNote mode={mode} />
            <p className="note">{mode === 'look' ? '' : 'If it needs a yes while you are away, it waits for you. '}Each run uses your Claude plan and stops near ${stopAtUsd.toFixed(2)} worth of it.</p>
            {!box && !noBox && <p className="note" role="status">Looking up your team and skills…</p>}
          </>
        )}
        {(trouble || (!isReminder && noBox)) && <p className="wrong" role="alert">{trouble || noBox}</p>}
        <div className="actions"><button type="submit" className="main" disabled={!isReady || isSaving}>{id ? 'Save changes' : isReminder ? 'Remind me' : 'Start this routine'}</button><button type="button" className="plain" onClick={close}>Cancel</button></div>
      </div>
    </form>
  );
}
