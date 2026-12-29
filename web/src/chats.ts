import { useCallback, useEffect, useState } from 'react';
import { create } from 'zustand';
import type { TeamJob } from '../../shared/goal.ts';
import type { NewAgent } from '../../shared/agent-file.ts';
import type { ChatInfo, ChatLine, ChatMode, ChatView, OpenBox, Toolbox } from '../../shared/types.ts';
import type { ChatTool } from '../../shared/tools.ts';
import { post, said, send } from './api.ts';
import { saved, save } from './saved.ts';
import { addTo } from './drafts.ts';
import { useStore } from './store.ts';

const LOOK_AGAIN_MS = 5000;
/** A chat that could not be reached is tried again after this. */
const RETRY_MS = 3000;

interface Desk {
  /** Which chat lies open, per space. `id` is null while nothing is chosen, and 'new' while you write a new one. */
  open: Readonly<Record<string, { project: string; id: string | null }>>;
  /** What you were writing, kept when you look somewhere else. Never saved to disk. */
  drafts: Readonly<Record<string, string>>;
  show: (space: string, project: string, id: string | null) => void;
  write: (key: string, text: string) => void;
}
export const NEW = 'new';
export const newDraft = (space: string, project: string): string => `${space}.${project}.new`;
export const useDesk = create<Desk>((set, get) => ({
  open: {}, drafts: {},
  show: (space, project, id) => set({ open: { ...get().open, [space]: { project, id } } }),
  write: (key, text) => set({ drafts: { ...get().drafts, [key]: text } }),
}));

/** Opens the Chats page at one conversation. */
export function openChat(project: string, id: string): void {
  const { space, set } = useStore.getState();
  useDesk.getState().show(space, project, id);
  set({ focus: { level: 'place', id: 'chats' }, lift: null });
}

/** Fills in a new chat without sending it. */
export function prepareChat(space: string, project: string, text: string): void {
  const { show, write, drafts } = useDesk.getState();
  const key = newDraft(space, project);
  write(key, addTo(drafts[key] ?? '', text));
  show(space, project, NEW);
  useStore.getState().set({ focus: { level: 'place', id: 'chats' }, lift: null });
}

export interface NewChat { projectId: string; folderId: string; isTrusted: boolean; text: string; mode: ChatMode; model: string | null; agent: string | null; papers: readonly string[]; team?: TeamJob }
export const begin = (space: string, chat: NewChat): Promise<{ id: string }> => post('/api/chats/start', { space, ...chat });
export interface NewOpenChat { projectId: string; folderId: string; text: string; mode: ChatMode; model: string; isFine: boolean }
export const beginOpen = (space: string, chat: NewOpenChat): Promise<{ id: string }> => post('/api/chats/start-open', { space, ...chat });

/** Which tool a new chat starts with, and the model you took last. Only a habit, so it is kept in this browser. */
export const usualTool = (): ChatTool => (saved('chat-tool') === 'opencode' ? 'opencode' : 'claude-code');
export const setUsualTool = (tool: ChatTool): void => save('chat-tool', tool);
export const usualModel = (): string => saved('chat-model') ?? '';
export const setUsualModel = (model: string): void => save('chat-model', model);

/** Who can answer through OpenCode. Asking takes a few seconds the first time, and sends nothing to anyone. */
export function useOpenBox(space: string, project: string): { box: OpenBox | null; trouble: string } {
  const [state, setState] = useState<{ box: OpenBox | null; trouble: string }>({ box: null, trouble: '' });
  useEffect(() => {
    let isHere = true;
    setState({ box: null, trouble: '' });
    post<OpenBox>('/api/chats/open-box', { space, projectId: project }).then((box) => { if (isHere) setState({ box, trouble: '' }); }, (error: unknown) => { if (isHere) setState({ box: null, trouble: said(error) }); });
    return () => { isHere = false; };
  }, [space, project]);
  return state;
}
export const say = (space: string, id: string, text: string, mode: ChatMode, model: string | null, papers: readonly string[], isFine?: boolean): Promise<{ id: string; isCopy: boolean }> => post('/api/chats/say', { space, id, text, mode, model, papers, ...(isFine ? { isFine } : {}) });
export const answer = (space: string, id: string, askId: string, how: 'once' | 'always' | 'no', answers?: Record<string, string>): Promise<unknown> => post('/api/chats/answer', { space, id, askId, how, ...(answers && { answers }) });
export const stop = (space: string, id: string): Promise<unknown> => post('/api/chats/stop', { space, id });
/** You have seen that a chat stopped too early. */
export const noted = (space: string, id: string): Promise<unknown> => post('/api/chats/noted', { space, id });
export const keep = (space: string, id: string, note: { title?: string; pinned?: boolean; away?: boolean }): Promise<unknown> => post('/api/chats/keep', { space, id, ...note });
export const hire = (space: string, projectId: string, folderId: string, everywhere: boolean, agent: NewAgent): Promise<{ name: string }> => post('/api/agents/new', { space, projectId, folderId, everywhere, ...agent });

/** The chats of a project, looked at again every few seconds while the page is in front. */
export function useChatList(space: string, project: string): { chats: ChatInfo[] | null; trouble: string; look: () => void } {
  const [state, setState] = useState<{ chats: ChatInfo[] | null; trouble: string }>({ chats: null, trouble: '' });
  const [turn, setTurn] = useState(0);
  useEffect(() => { setState({ chats: null, trouble: '' }); }, [space, project]);
  useEffect(() => {
    if (!project) return;
    const gone = new AbortController();
    let timer = 0;
    const look = async (): Promise<void> => {
      if (!document.hidden) {
        try { setState({ chats: await send<ChatInfo[]>(`/api/chats?${new URLSearchParams({ space, project })}`, { signal: gone.signal }), trouble: '' }); }
        catch (error) { if (!gone.signal.aborted) setState((s) => ({ ...s, trouble: said(error) })); }
      }
      if (!gone.signal.aborted) timer = window.setTimeout(() => void look(), LOOK_AGAIN_MS);
    };
    void look();
    return () => { gone.abort(); clearTimeout(timer); };
  }, [space, project, turn]);
  return { ...state, look: useCallback(() => setTurn((n) => n + 1), []) };
}

export type Talk = Omit<ChatView, 'base'> & { base: ChatLine[] };

/** One conversation, live. */
export function useTalk(space: string, id: string): { talk: Talk | null; trouble: string } {
  const [talk, setTalk] = useState<Talk | null>(null);
  const [trouble, setTrouble] = useState('');
  useEffect(() => {
    let source: EventSource;
    let timer = 0;
    const text = (event: Event): string => JSON.parse((event as MessageEvent<string>).data) as string;
    const connect = (): void => {
      source = new EventSource(`/api/chat?${new URLSearchParams({ space, id })}`);
      source.addEventListener('chat', (event) => {
        const { base, ...view } = JSON.parse((event as MessageEvent<string>).data) as ChatView;
        setTalk((before) => ({ ...view, base: base ?? before?.base ?? [] }));
        setTrouble('');
      });
      source.addEventListener('trouble', (event) => setTrouble(text(event)));
      source.addEventListener('gone', (event) => { source.close(); setTrouble(text(event)); });
      source.onerror = () => {
        setTrouble('Lost the connection. Trying again.');
        if (source.readyState === EventSource.CLOSED) timer = window.setTimeout(connect, RETRY_MS);
      };
    };
    connect();
    return () => { source.close(); clearTimeout(timer); };
  }, [space, id]);
  return { talk, trouble };
}

/** What can be used in a folder of this project. Asking takes a second or two the first time. */
export function useToolbox(space: string, project: string, folder: string | null, turn = 0): { box: Toolbox | null; trouble: string } {
  const [state, setState] = useState<{ box: Toolbox | null; trouble: string }>({ box: null, trouble: '' });
  useEffect(() => {
    if (!project) return;
    let isHere = true;
    setState((s) => ({ ...s, trouble: '' }));
    post<Toolbox>('/api/toolbox', { space, projectId: project, folderId: folder }).then((box) => { if (isHere) setState({ box, trouble: '' }); }, (error: unknown) => { if (isHere) setState({ box: null, trouble: said(error) }); });
    return () => { isHere = false; };
  }, [space, project, folder, turn]);
  return state;
}
