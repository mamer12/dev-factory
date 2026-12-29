import { type DragEvent, useEffect, useRef, useState } from 'react';
import type { Paper, PaperView } from '../../../shared/types.ts';
import { said, send } from '../api.ts';
import { addPaper, fileOf, KINDS, ONE_PAPER, removePaper, size, usePapers } from '../papers.ts';
import { Markdown } from './Markdown.tsx';
import { ago } from './words.ts';

const TAKES = '.pdf,.docx,.xlsx,.pptx,.md,.txt,.csv,.json,.html,image/png,image/jpeg,image/webp,image/gif,text/*';
interface Props { space: string; project: { id: string; name: string }; open: (id: string | null) => void }

/** The documents of a project. Only what you put here yourself. */
export function Papers({ space, project, open }: Props) {
  const { papers, trouble: lost, look } = usePapers(space, project.id);
  const [adding, setAdding] = useState('');
  const [troubles, setTroubles] = useState<readonly string[]>([]);
  const [isOver, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const add = async (files: readonly File[]): Promise<void> => {
    if (adding || files.length === 0) return;
    setTroubles([]);
    for (const file of files) {
      setAdding(file.name);
      try { await addPaper(space, project.id, file); } catch (error) { setTroubles((t) => [...t, `${file.name}: ${said(error)}`]); }
      look();
    }
    setAdding('');
  };
  const drop = (e: DragEvent): void => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); };
  return (
    <div className="talk-page papers" data-over={isOver || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={drop}>
      <header><button type="button" className="plain back" onClick={() => open(null)}>All chats</button><h2>Documents of {project.name}</h2>
        <div className="actions"><button type="button" className="go" aria-disabled={adding !== ''} onClick={() => input.current?.click()}>Add documents</button></div>
      </header>
      <input ref={input} type="file" multiple hidden accept={TAKES} onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <div className="said"><div>
        <p className="note" role="status">{adding ? `Adding ${adding}…` : 'Add files, or drop them here. PDF, Word, Excel, PowerPoint, pictures and text. A copy is kept on this computer, and Claude only sees one when you send it along with a message.'}</p>
        {[...troubles, ...(lost ? [lost] : [])].map((t) => <p key={t} className="wrong" role="alert">{t}</p>)}
        {papers && papers.length > 0 && <ul className="paper-list">{papers.map((p) => <li key={p.id}><button type="button" onClick={() => open(ONE_PAPER + p.id)}><i data-kind={p.kind}>{KINDS[p.kind]}</i><b dir="auto">{p.name}</b><span>{size(p.bytes)}, added {ago(p.at)}</span></button></li>)}</ul>}
      </div></div>
    </div>
  );
}

/** One document, to read. */
export function OnePaper({ space, id, open }: { space: string; id: string; open: (id: string | null) => void }) {
  const [view, setView] = useState<PaperView | null>(null);
  const [trouble, setTrouble] = useState('');
  const [isSure, setSure] = useState(false);
  useEffect(() => {
    const gone = new AbortController();
    send<PaperView>(`/api/paper?${new URLSearchParams({ space, id })}`, { signal: gone.signal }).then(setView, (error: unknown) => { if (!gone.signal.aborted) setTrouble(said(error)); });
    return () => gone.abort();
  }, [space, id]);
  const back = (): void => open('papers');
  const remove = async (): Promise<void> => { try { await removePaper(space, id); back(); } catch (error) { setTrouble(said(error)); } };
  const isWide = view?.text === null && view.paper.kind === 'pdf';
  return (
    <div className="talk-page papers">
      <header>
        <button type="button" className="plain back" data-always onClick={back}>All documents</button><h2 dir="auto">{view?.paper.name ?? ''}</h2>
        <div className="actions">
          {isSure ? <><button type="button" className="plain stop" onClick={() => void remove()}>Yes, take it away</button><button type="button" className="plain" onClick={() => setSure(false)}>Keep it</button></> : <button type="button" className="plain" onClick={() => setSure(true)}>Take away</button>}
        </div>
      </header>
      {isSure && <p className="note sure">Only the copy in Dev Factory goes. The file you added it from stays where it is.</p>}
      {trouble && <p className="wrong" role="alert">{trouble}</p>}
      {view && isWide && <iframe title={view.paper.name} src={fileOf(space, id)} />}
      {view && !isWide && (
        <div className="said" tabIndex={0}><div>
          {view.isCut && <p className="note">This is a long document. Only its first part is shown here. Claude can read all of it.</p>}
          {view.paper.kind === 'picture' ? <img src={fileOf(space, id)} alt={view.paper.name} /> : <Words paper={view.paper} text={view.text ?? ''} />}
        </div></div>
      )}
      {!view && !trouble && <p className="note" role="status">Opening the document…</p>}
    </div>
  );
}

const Words = ({ paper, text }: { paper: Paper; text: string }) => (paper.kind !== 'text' || /\.(?:md|markdown)$/i.test(paper.name) ? <Markdown text={text} /> : <pre className="words" dir="auto">{text}</pre>);

/** Documents that go along with the next message. */
export function HandOver({ space, project, picked, pick }: { space: string; project: string; picked: readonly string[]; pick: (ids: readonly string[]) => void }) {
  const [isOpen, setOpen] = useState(false);
  const { papers } = usePapers(space, project);
  if (!papers?.length) return null;
  return (
    <div className="hand" onKeyDown={(e) => { if (e.key === 'Escape' && isOpen) { e.stopPropagation(); e.nativeEvent.stopPropagation(); setOpen(false); } }}>
      <button type="button" className="plain" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>Documents{picked.length > 0 && ` (${picked.length})`}</button>
      {isOpen && (
        <fieldset><legend>Send along with this message</legend>
          {papers.map((p) => <label key={p.id}><input type="checkbox" checked={picked.includes(p.id)} disabled={!picked.includes(p.id) && picked.length >= 10} onChange={(e) => pick(e.target.checked ? [...picked, p.id] : picked.filter((id) => id !== p.id))} /><span dir="auto">{p.name}</span></label>)}
        </fieldset>
      )}
    </div>
  );
}
