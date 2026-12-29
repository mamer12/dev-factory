import { type ReactNode, useState } from 'react';
import { CHAT_TOOLS, type ChatTool, toolName } from '../../../shared/tools.ts';
import { EVERYONE, type TeamJob } from '../../../shared/goal.ts';
import type { ChatMode } from '../../../shared/types.ts';
import { said } from '../api.ts';
import { begin, newDraft, setUsualTool, useToolbox, usualTool } from '../chats.ts';
import { useStore } from '../store.ts';
import { Composer, Freedom, ModeNote } from './Composer.tsx';
import { HandOver } from './Papers.tsx';
import { NewHelper } from './NewHelper.tsx';
import { NewTeam } from './NewTeam.tsx';
import { TeamGoal } from './TeamGoal.tsx';
import { NewOpenChat } from './NewOpenChat.tsx';

interface Props { space: string; project: { id: string; name: string }; open: (id: string | null) => void; changed: () => void }

/** A new chat, or work for someone on the team or for all of them. */
export function NewChat(props: Props) {
  const mayChoose = useStore((s) => s.setup?.tools.includes('opencode') ?? false);
  const [chosen, setChosen] = useState<ChatTool>(usualTool);
  const tool = mayChoose ? chosen : 'claude-code';
  const picker = mayChoose && (
    <div className="works-with" role="group" aria-label="Works with">
      {CHAT_TOOLS.map((t) => <button key={t} type="button" aria-pressed={t === tool} onClick={() => { setChosen(t); setUsualTool(t); }}>{toolName(t)}</button>)}
    </div>
  );
  return tool === 'opencode' ? <NewOpenChat {...props} picker={picker} /> : <NewClaudeChat {...props} picker={picker} />;
}

function NewClaudeChat({ space, project, open, changed, picker }: Props & { picker: ReactNode }) {
  const [folderId, setFolder] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const { box, trouble: noBox } = useToolbox(space, project.id, folderId, turn);
  const [agent, setAgent] = useState('');
  const [job, setJob] = useState<TeamJob>({ members: [], stopAtUsd: 5 });
  const [chosenMode, setMode] = useState<ChatMode>('ask');
  const [model, setModel] = useState<string | null>(null);
  const [trusted, setTrusted] = useState('');
  const [trouble, setTrouble] = useState('');
  const [papers, setPapers] = useState<readonly string[]>([]);
  const [isHiring, setHiring] = useState<'one' | 'team' | null>(null);
  const folder = box?.folders.find((f) => f.id === folderId) ?? box?.folders[0];
  const isTrusted = folder !== undefined && (folder.isKnown || trusted === folder.id);
  const who = box?.agents.find((a) => a.name === agent);
  const isTeam = agent === EVERYONE && (box?.agents.length ?? 0) > 0;
  /** Only those who are in this folder. */
  const team = { ...job, members: job.members.filter((m) => box?.agents.some((a) => a.name === m)) };
  // Who may only look cannot hand out work.
  const mode = isTeam && chosenMode === 'look' ? 'ask' : chosenMode;
  const send = async (text: string): Promise<boolean> => {
    if (!folder) return false;
    setTrouble('');
    try {
      const { id } = await begin(space, { projectId: project.id, folderId: folder.id, isTrusted, text, mode, model, agent: who?.name ?? null, papers, ...(isTeam && { team }) });
      changed();
      open(id);
      return true;
    } catch (error) { setTrouble(said(error)); return false; }
  };
  if (isHiring === 'team' && folder) return <NewTeam space={space} project={project} folderId={folder.id} here={box?.agents.map((a) => a.name) ?? []} close={(isChanged) => { setHiring(null); if (isChanged) setTurn((n) => n + 1); }} />;
  if (isHiring && folder) return <NewHelper space={space} project={project} folderId={folder.id} close={(name) => { setHiring(null); if (name) { setAgent(name); setTurn((n) => n + 1); } }} />;
  return (
    <div className="talk-page new-chat">
      <header><button type="button" className="plain back" onClick={() => open(null)}>All chats</button><h2>New work for {project.name}</h2></header>
      <div className="said"><div>
        {picker}
        <label>Who does it
          <select className="field" value={isTeam ? EVERYONE : who?.name ?? ''} onChange={(e) => setAgent(e.target.value)}><option value="">Claude</option>{box && box.agents.length > 0 && <option value={EVERYONE}>The whole team, for one goal</option>}{box?.agents.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}</select>
        </label>
        {who && <p className="note" dir="auto">{who.about}</p>}
        {isTeam && box && <TeamGoal helpers={box.agents} job={team} set={setJob} />}
        <div className="actions"><button type="button" className="plain" disabled={!folder} onClick={() => setHiring('one')}>New team member</button><button type="button" className="plain" disabled={!box || !folder} onClick={() => setHiring('team')}>A whole team</button></div>
        {box && box.folders.length > 1 && (
          <label>Folder
            <select className="field" value={folder?.id} onChange={(e) => setFolder(e.target.value)}>{box.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
          </label>
        )}
        {folder && !folder.isKnown && (
          <label className="trust"><input type="checkbox" checked={trusted === folder.id} onChange={(e) => setTrusted(e.target.checked ? folder.id : '')} /><span><b>I trust the folder “{folder.name}”</b>Claude has never worked here. Settings inside this folder could run programs on your computer.</span></label>
        )}
        {!box && !noBox && <p className="note" role="status">Looking up your team and skills…</p>}
      </div></div>
      <footer>
        {(trouble || noBox) && <p className="wrong" role="alert">{trouble || noBox}</p>}
        <Composer draft={newDraft(space, project.id)} label={isTeam ? 'The goal' : 'What should be done'} placeholder={isTeam ? 'What do you want to have in the end?' : 'What should be done? / for a skill'} skills={box?.skills ?? null} send={send} button="Start" blocked={!isTrusted}>
          <HandOver space={space} project={project.id} picked={papers} pick={setPapers} />
          <Freedom mode={mode} setMode={setMode} model={model} setModel={setModel} models={box?.models ?? []} usual="Usual model" isLead={isTeam} />
        </Composer>
        <ModeNote mode={mode} />
      </footer>
    </div>
  );
}
