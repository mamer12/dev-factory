import { type ReactNode, useState } from 'react';
import type { ChatMode, Company } from '../../../shared/types.ts';
import { said } from '../api.ts';
import { newDraft, beginOpen, setUsualModel, useOpenBox, usualModel } from '../chats.ts';
import { Composer, Mode, ModeNote } from './Composer.tsx';

interface Props { space: string; project: { id: string; name: string }; open: (id: string | null) => void; changed: () => void; picker: ReactNode }

const usd = (n: number): string => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
type Model = Company['models'][number];
const isPriced = ({ inUsd, outUsd }: Model): boolean => inUsd > 0 || outUsd > 0;
const priceOf = ({ inUsd, outUsd }: Model): string => (inUsd > 0 || outUsd > 0 ? `${usd(inUsd)} to read and ${usd(outUsd)} to write a million tokens` : 'listed as free');

/** A new chat with a model of another company, through OpenCode. */
export function NewOpenChat({ space, project, open, changed, picker }: Props) {
  const { box, trouble: noBox } = useOpenBox(space, project.id);
  const [folderId, setFolder] = useState<string | null>(null);
  const [mode, setMode] = useState<ChatMode>('ask');
  const [companyId, setCompany] = useState(() => usualModel().split('/')[0]!);
  const [modelId, setModel] = useState(usualModel);
  /** Which company you said may read this project. Choosing another one asks again. */
  const [fineFor, setFineFor] = useState('');
  const [trouble, setTrouble] = useState('');
  const folder = box?.folders.find((f) => f.id === folderId) ?? box?.folders[0];
  const company = box?.companies.find((c) => c.id === companyId);
  const model = company?.models.find((m) => m.id === modelId);
  const isFine = company !== undefined && fineFor === company.id;
  const send = async (text: string): Promise<boolean> => {
    if (!folder || !model || !isFine) return false;
    setTrouble('');
    try {
      const { id } = await beginOpen(space, { projectId: project.id, folderId: folder.id, text, mode, model: model.id, isFine });
      setUsualModel(model.id);
      changed();
      open(id);
      return true;
    } catch (error) { setTrouble(said(error)); return false; }
  };
  return (
    <div className="talk-page new-chat">
      <header><button type="button" className="plain back" onClick={() => open(null)}>All chats</button><h2>New work for {project.name}</h2></header>
      <div className="said"><div>
        {picker}
        {!box && !noBox && <p className="note" role="status">Asking OpenCode which models you have…</p>}
        {box && (
          <>
            <label>Company
              <select className="field" value={company?.id ?? ''} onChange={(e) => { setCompany(e.target.value); setModel(''); }}><option value="" disabled>Choose who answers</option>{box.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </label>
            {company && (
              <label>Model
                <select className="field" value={model?.id ?? ''} onChange={(e) => setModel(e.target.value)}><option value="" disabled>Choose a model</option>{company.models.map((m) => <option key={m.id} value={m.id}>{m.name}{isPriced(m) || /\bfree\b/i.test(m.name) ? '' : ' (free)'}</option>)}</select>
              </label>
            )}
            {model && <p className="note">Price: {priceOf(model)}, says OpenCode. {company?.isHere || !isPriced(model) ? '' : 'It is billed by the company, not by your Claude plan, and one message stops at about $5.'}</p>}
            {box.folders.length > 1 && (
              <label>Folder
                <select className="field" value={folder?.id} onChange={(e) => setFolder(e.target.value)}>{box.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
              </label>
            )}
            {folder?.closed && <p className="wrong" role="alert">{folder.closed}</p>}
            {company && !folder?.closed && (
              <label className="trust"><input type="checkbox" checked={isFine} onChange={(e) => setFineFor(e.target.checked ? company.id : '')} /><span>
                <b>{company.isHere ? `${company.name} may read “${project.name}”` : `It is fine that ${company.name} gets to see “${project.name}”`}</b>
                {company.isHere ? 'This model runs on your computer.' : 'What you write and the files it reads are sent there. Some companies learn from it, above all with free models. Do not use this for anything your work keeps private.'}
              </span></label>
            )}
          </>
        )}
      </div></div>
      <footer>
        {(trouble || noBox) && <p className="wrong" role="alert">{trouble || noBox}</p>}
        <Composer draft={newDraft(space, project.id)} label="What should be done" placeholder="What should be done?" send={send} button="Start" blocked={!model || !isFine || !folder || folder.closed !== null}>
          <Mode mode={mode} setMode={setMode} tool="opencode" />
        </Composer>
        <ModeNote mode={mode} tool="opencode" />
      </footer>
    </div>
  );
}
