import { useEffect } from 'react';
import { create } from 'zustand';
import type { Mail, MailRoom } from '../../shared/types.ts';
import { post, said, send } from './api.ts';
import { save, saved } from './saved.ts';
import { useStore } from './store.ts';

const LOOK_AGAIN_MS = 60_000;

interface Box { space: string; room: MailRoom | null; trouble: string; /** The newest message you have seen. */ seenAt: number }
export const useMail = create<Box>(() => ({ space: '', room: null, trouble: '', seenAt: 0 }));

const seenKey = (space: string): string => `mail-seen.${space}`;

/** Goes up with every question, so a slow answer to an old one cannot bring back what was just switched off. */
let asked = 0;

export async function lookAtMail(space: string): Promise<void> {
  const mine = ++asked;
  const isHere = (): boolean => useStore.getState().space === space && mine === asked;
  try {
    const room = await send<MailRoom>(`/api/mail?${new URLSearchParams({ space })}`, { headers: { 'X-Office-Token': useStore.getState().token } });
    if (isHere()) useMail.setState({ space, room, trouble: '' });
  } catch (error) { if (isHere()) useMail.setState({ trouble: said(error) }); }
}

export async function chooseMail(space: string, isOn: boolean): Promise<void> {
  asked++;
  const room = await post<MailRoom>('/api/mail/choose', { space, isOn });
  if (useStore.getState().space !== space) return; // the space you went to has its own question running
  asked++; // drops what was asked while this was being saved
  useMail.setState({ space, room, trouble: '' });
}

/** Looks for as long as the page is open. What belongs to one space is dropped before the next one is asked for. */
export function useMailWatch(space: string): void {
  useEffect(() => {
    useMail.setState({ space, room: null, trouble: '', seenAt: Number(saved(seenKey(space))) || 0 });
    if (!space) return;
    void lookAtMail(space);
    const timer = setInterval(() => void lookAtMail(space), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [space]);
}

export function markSeen(space: string, messages: readonly Mail[]): void {
  const newest = messages.reduce((at, m) => Math.max(at, m.arrivedAt), 0);
  if (newest <= useMail.getState().seenAt) return;
  save(seenKey(space), String(newest));
  useMail.setState({ seenAt: newest });
}
