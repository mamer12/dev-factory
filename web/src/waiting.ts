import { useEffect } from 'react';
import { create } from 'zustand';
import type { Waiting } from '../../shared/types.ts';
import { send } from './api.ts';

const LOOK_AGAIN_MS = 3000;

export const useWaiting = create<{ space: string; list: readonly Waiting[] }>(() => ({ space: '', list: [] }));

/** Looks for chats that wait for a yes or an answer, for as long as the page is open. */
export function useKnocks(space: string): void {
  useEffect(() => {
    useWaiting.setState({ space, list: [] });
    if (!space) return; // the page is still opening
    const gone = new AbortController();
    let timer = 0;
    const look = async (): Promise<void> => {
      // A miss is not worth a word: the page itself says when the connection is lost, and this asks again.
      try { useWaiting.setState({ space, list: await send<Waiting[]>(`/api/waiting?${new URLSearchParams({ space })}`, { signal: gone.signal }) }); } catch { /* next time */ }
      if (!gone.signal.aborted) timer = window.setTimeout(() => void look(), LOOK_AGAIN_MS);
    };
    void look();
    return () => { gone.abort(); clearTimeout(timer); };
  }, [space]);
}
