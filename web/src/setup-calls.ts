import type { Found, FoundProject, Setup, SpaceInfo } from '../../shared/types.ts';
import { changes, type Draft } from './setup.ts';
import { enterSpace, useStore } from './store.ts';

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Office-Token': useStore.getState().token }, body: JSON.stringify(body) });
  const answer = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(answer.error ?? 'Something went wrong. Try again.');
  return answer;
}

export const lookAround = (): Promise<Found> => post('/api/setup/scan', {});
export const checkFolder = (path: string): Promise<FoundProject> => post('/api/setup/folder', { path });

export async function finish(draft: Draft, projects: readonly FoundProject[]): Promise<void> {
  const { style, time, layout, view, mood, space, set } = useStore.getState();
  const answer = await post<{ spaces: SpaceInfo[]; setup: Setup }>('/api/setup', {
    callMe: draft.callMe.trim(), packs: draft.packs, tools: draft.tools, world: { look: style, time, layout, view, mood },
    spaces: draft.spaces.map(({ id, name }) => ({ id, name: name.trim() || 'My office' })), placed: changes(projects, draft),
  });
  set({ spaces: answer.spaces, setup: answer.setup, settingUp: false, preview: null });
  enterSpace(answer.spaces.find((s) => s.id === space)?.id ?? answer.spaces[0]!.id);
}
