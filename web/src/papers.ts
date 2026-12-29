import { useCallback, useEffect, useState } from 'react';
import type { Paper } from '../../shared/types.ts';
import { post, said, send } from './api.ts';
import { useStore } from './store.ts';

/** The page of documents, and one document, in place of a chat. */
export const PAPERS = 'papers';
export const ONE_PAPER = 'paper:';

export const fileOf = (space: string, id: string): string => `/api/paper/file?${new URLSearchParams({ space, id })}`;
export const addPaper = (space: string, project: string, file: File): Promise<Paper> => send(`/api/papers?${new URLSearchParams({ space, project, name: file.name })}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Office-Token': useStore.getState().token }, body: file });
export const removePaper = (space: string, id: string): Promise<unknown> => post('/api/papers/remove', { space, id });

export function usePapers(space: string, project: string): { papers: Paper[] | null; trouble: string; look: () => void } {
  const [state, setState] = useState<{ papers: Paper[] | null; trouble: string }>({ papers: null, trouble: '' });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const gone = new AbortController();
    send<Paper[]>(`/api/papers?${new URLSearchParams({ space, project })}`, { signal: gone.signal })
      .then((papers) => setState({ papers, trouble: '' }), (error: unknown) => { if (!gone.signal.aborted) setState((s) => ({ ...s, trouble: said(error) })); });
    return () => gone.abort();
  }, [space, project, turn]);
  return { ...state, look: useCallback(() => setTurn((n) => n + 1), []) };
}

export const KINDS: Readonly<Record<Paper['kind'], string>> = { pdf: 'PDF', picture: 'Picture', text: 'Text', docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint' };
export const size = (bytes: number): string => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
