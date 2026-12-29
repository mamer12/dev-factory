import { useStore } from './store.ts';
import { create } from 'zustand';
import type { Idea, IdeaRoom, IdeaState } from '../../shared/types.ts';
import { post, said, send } from './api.ts';

export const openRoom = (space: string, project: string, signal: AbortSignal): Promise<IdeaRoom> => send<IdeaRoom>(`/api/ideas?${new URLSearchParams({ space, project })}`, { signal });
export const mark = (space: string, id: string, state: IdeaState): Promise<unknown> => post('/api/ideas/mark', { space, id, state });
/** A project of its own, in a new folder next to the one the idea is about. */
export const makeProject = (space: string, beside: string, name: string, notes: string): Promise<{ id: string }> => post('/api/projects/new', { space, beside, name, notes });
/** The town hears about a new project a moment later. Waits for it, but not for ever. */
export const arrives = (space: string, id: string, longest = 6000): Promise<boolean> => new Promise((resolve) => {
  const isThere = (): boolean => { const s = useStore.getState(); return s.space === space && (s.snapshot?.departments.some((d) => d.id === id) ?? false); };
  if (isThere()) { resolve(true); return; }
  const end = (found: boolean): void => { stop(); clearTimeout(late); resolve(found); };
  const stop = useStore.subscribe(() => { if (isThere()) end(true); });
  const late = setTimeout(() => end(false), longest);
});
export const money = (usd: number): string => `$${usd.toFixed(2)}`;

interface Outcome { news: string; trouble: string }
interface Runs {
  /** The room that is being thought about, as space and project. It goes on when the page is closed. */
  running: string | null;
  last: Readonly<Record<string, Outcome>>;
  /** Goes up when a run ends, so an open page looks again. */
  ended: number;
  think: (room: string, space: string, listId: string, thought: string) => Promise<boolean>;
}

export const useRuns = create<Runs>((set, get) => ({
  running: null, last: {}, ended: 0,
  think: async (room, space, listId, thought) => {
    if (get().running) return false;
    set({ running: room, last: { ...get().last, [room]: { news: '', trouble: '' } } });
    let outcome: Outcome;
    try {
      const { cards, costUsd } = await post<{ cards: Idea[]; costUsd: number }>('/api/ideas/think', { space, listId, thought });
      outcome = { news: `${cards.length} new ${cards.length === 1 ? 'idea' : 'ideas'}. That used about ${money(costUsd)} worth of your Claude plan.`, trouble: '' };
    } catch (error) { outcome = { news: '', trouble: said(error) }; }
    set({ running: null, last: { ...get().last, [room]: outcome }, ended: get().ended + 1 });
    return !outcome.trouble;
  },
}));
