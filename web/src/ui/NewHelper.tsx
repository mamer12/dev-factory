import { useState } from 'react';
import { agentFile, agentSlug, LONGEST_AGENT, type NewAgent, RIGHTS, type Rights } from '../../../shared/agent-file.ts';
import { said } from '../api.ts';
import { hire } from '../chats.ts';
import { MAY } from './words.ts';

interface Props { space: string; project: { id: string; name: string }; folderId: string; /** With the name of the new one, or null when nothing was made. */ close: (name: string | null) => void }

/** A new team member. What you see at the bottom is exactly the file that is saved. */
export function NewHelper({ space, project, folderId, close }: Props) {
  const [agent, setAgent] = useState<NewAgent>({ name: '', about: '', instructions: '', may: 'read' });
  const [everywhere, setEverywhere] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [isSaving, setSaving] = useState(false);
  const slug = agentSlug(agent.name);
  const isReady = slug !== '' && agent.about.trim() !== '' && agent.instructions.trim() !== '';
  const save = async (): Promise<void> => {
    if (!isReady || isSaving) return;
    setSaving(true);
    setTrouble('');
    try { close((await hire(space, project.id, folderId, everywhere, agent)).name); } catch (error) { setTrouble(said(error)); setSaving(false); }
  };
  return (
    <form className="talk-page new-chat" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <header><button type="button" className="plain" onClick={() => close(null)}>Back</button><h2>New team member</h2></header>
      <div className="said"><div>
        <label>Name<input className="field" autoFocus maxLength={LONGEST_AGENT.name} placeholder="Menu writer" value={agent.name} onChange={(e) => setAgent({ ...agent, name: e.target.value })} /></label>
        {agent.name.trim() !== '' && !slug && <p className="note">Claude Code needs at least two English letters in the name. You can show another name in the city.</p>}
        <label>When to ask them<input className="field" maxLength={LONGEST_AGENT.about} placeholder="Writes and checks menus" value={agent.about} onChange={(e) => setAgent({ ...agent, about: e.target.value })} dir="auto" /></label>
        <label>How they work<textarea className="field" rows={5} maxLength={LONGEST_AGENT.instructions} placeholder="Keep names short. Always check the price list first." value={agent.instructions} onChange={(e) => setAgent({ ...agent, instructions: e.target.value })} dir="auto" /></label>
        <label>What they may do<select className="field" value={agent.may} onChange={(e) => setAgent({ ...agent, may: e.target.value as Rights })}>{RIGHTS.map((r) => <option key={r} value={r}>{MAY[r]}</option>)}</select></label>
        <label className="trust"><input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} /><span><b>For all my projects</b>Otherwise only for {project.name}, and saved inside that project.</span></label>
        {isReady && <details><summary>See the file that will be saved</summary><p className="note">{everywhere ? 'In your own Claude Code folder' : `In ${project.name}`}: agents/{slug}.md</p><pre tabIndex={0}>{agentFile(agent)}</pre></details>}
      </div></div>
      <footer>{trouble && <p className="wrong" role="alert">{trouble}</p>}<div className="actions"><button type="submit" className="main" disabled={!isReady || isSaving}>Add to the team</button></div></footer>
    </form>
  );
}
