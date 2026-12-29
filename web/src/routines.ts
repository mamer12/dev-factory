import { useEffect } from 'react';
import { create } from 'zustand';
import type { Routine, RoutineDraft } from '../../shared/types.ts';
import { post, said, send } from './api.ts';
import { useStore } from './store.ts';

const LOOK_AGAIN_MS = 15_000;

interface Plans { space: string; routines: Routine[] | null; trouble: string }
export const usePlans = create<Plans>(() => ({ space: '', routines: null, trouble: '' }));

export async function lookAtPlans(space: string): Promise<void> {
  const isHere = (): boolean => useStore.getState().space === space;
  try {
    const routines = await send<Routine[]>(`/api/routines?${new URLSearchParams({ space })}`);
    if (isHere()) usePlans.setState({ space, routines, trouble: '' });
  } catch (error) { if (isHere()) usePlans.setState({ trouble: said(error) }); }
}
export async function savePlan(space: string, id: string | null, routine: RoutineDraft): Promise<void> {
  await post('/api/routines/save', { space, id, routine });
  await lookAtPlans(space);
}
export async function act(space: string, id: string, what: 'run' | 'pause' | 'resume' | 'remove' | 'done' | 'later'): Promise<void> {
  await post('/api/routines/act', { space, id, what });
  await lookAtPlans(space);
}

/** Reminders have to ring wherever you are in the city, so this looks for as long as the page is open. */
export function useWatch(space: string): void {
  useEffect(() => {
    usePlans.setState({ space, routines: null, trouble: '' });
    if (!space) return; // the page is still opening
    void lookAtPlans(space);
    const timer = setInterval(() => void lookAtPlans(space), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [space]);
}

/** Good beginnings for any kind of work. They only fill in the form. */
export const STARTERS: readonly { title: string; text: string; days: number[]; time: string }[] = [
  { title: 'Morning summary', text: 'Look at what changed in this project since yesterday. Tell me in a few plain lines what was finished, what is stuck, and what I should look at first.', days: [0, 1, 2, 3, 4], time: '08:30' },
  { title: 'Weekly review', text: 'Look back at this week in this project. What moved forward, what did not, and which three things matter most next week? Keep it short.', days: [4], time: '16:00' },
  { title: 'Look for loose ends', text: 'Look through this project for unfinished notes, open questions and things that no longer fit together. List the five most important ones, with where you found them.', days: [0], time: '10:00' },
];
