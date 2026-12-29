import { useState } from 'react';
import { agentFile, agentSlug } from '../../../shared/agent-file.ts';
import { PACKS } from '../../../shared/packs.ts';
import { teamOf } from '../../../shared/team.ts';
import { Refused, said } from '../api.ts';
import { MAY } from './words.ts';
import { hire } from '../chats.ts';
import { useStore } from '../store.ts';

interface Props { space: string; project: { id: string; name: string }; folderId: string; /** Helpers that can be asked here already. */ here: readonly string[]; close: (isChanged: boolean) => void }

/** A whole team for a profession. Every member is an ordinary helper file, shown before it is saved. */
export function NewTeam({ space, project, folderId, here, close }: Props) {
  const mine = useStore((s) => s.setup?.packs[0]);
  const [field, setField] = useState(mine ?? PACKS[0]!.id);
  const [left, setLeft] = useState<readonly string[]>([]);
  const [everywhere, setEverywhere] = useState(false);
  const [added, setAdded] = useState<readonly string[]>([]);
  const [kept, setKept] = useState<readonly string[]>([]);
  const [trouble, setTrouble] = useState('');
  const [isSaving, setSaving] = useState(false);
  const pack = PACKS.find((p) => p.id === field) ?? PACKS[0]!;
  const team = teamOf(pack, everywhere);
  // Who is here may only help in this project, so for all projects they can still be added.
  const isHere = (name: string): boolean => added.includes(agentSlug(name)) || (!everywhere && here.includes(agentSlug(name)));
  const wanted = team.filter((a) => !isHere(a.name) && !left.includes(a.name));
  const save = async (): Promise<void> => {
    if (wanted.length === 0 || isSaving) return;
    setSaving(true);
    setTrouble('');
    let [done, old] = [added, kept];
    try {
      // One after the other, so when one fails it is clear who is on the team and who is not.
      for (const agent of wanted) {
        // Someone with this name is there already. Their file stays as it is, and the others still come.
        const name = await hire(space, project.id, folderId, everywhere, agent).then((made) => made.name, (error: unknown) => { if (error instanceof Refused && error.status === 409) return null; throw error; });
        if (name === null) { old = [...old, agent.name]; setKept(old); }
        done = [...done, name ?? agentSlug(agent.name)];
        setAdded(done);
      }
      // What an older file allows is not what this page says, so that is told before it closes.
      if (old.length === 0) close(true); else setSaving(false);
    } catch (error) { setTrouble(said(error)); setSaving(false); }
  };
  return (
    <form className="talk-page new-chat" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <header><button type="button" className="plain" disabled={isSaving} onClick={() => close(added.length > 0)}>Back</button><h2>A whole team</h2></header>
      <div className="said"><div>
        <label>Kind of work<select className="field" autoFocus value={pack.id} disabled={isSaving} onChange={(e) => { setField(e.target.value); setLeft([]); setTrouble(''); }}>{PACKS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {team.map((a) => (
          <div key={a.name} className="member">
            <label className="trust"><input type="checkbox" disabled={isSaving || isHere(a.name)} checked={isHere(a.name) || !left.includes(a.name)} onChange={(e) => setLeft(e.target.checked ? left.filter((n) => n !== a.name) : [...left, a.name])} />
              <span><b>{a.name}</b>{a.about}. {kept.includes(a.name) ? 'There was already a file with this name. It was kept, and may allow more or less than the one here.' : isHere(a.name) ? 'Already on the team.' : `${MAY[a.may]}.`}</span></label>
            <details><summary>See the file</summary><pre tabIndex={0}>{agentFile(a)}</pre></details>
          </div>
        ))}
        <label className="trust"><input type="checkbox" checked={everywhere} disabled={isSaving || added.length > 0} onChange={(e) => setEverywhere(e.target.checked)} /><span><b>For all my projects</b>Otherwise only for {project.name}, and saved inside that project.</span></label>
      </div></div>
      <footer>{kept.length > 0 && <p role="status">Kept as they were: {kept.join(', ')}. Check what those files allow before you give them work.</p>}{trouble && <p className="wrong" role="alert">{added.length > 0 && `On the team so far: ${added.join(', ')}. `}{trouble}</p>}<div className="actions">{kept.length > 0 && wanted.length === 0 ? <button type="button" className="main" onClick={() => close(true)}>Done</button> : <button type="submit" className="main" disabled={wanted.length === 0 || isSaving}>{isSaving ? 'Adding…' : wanted.length === 0 ? 'Nobody to add' : `Add ${wanted.length} to the team`}</button>}</div></footer>
    </form>
  );
}
