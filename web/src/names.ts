import { useStore } from './store.ts';

export type Naming = { what: 'project'; id: string; name: string; group: string } | { what: 'person'; id: string; name: string };

/** Saves a name of your own. An empty one brings the old name back. The city changes with the next update. */
export async function giveName(naming: Naming): Promise<void> {
  const { space, token } = useStore.getState();
  const response = await fetch('/api/names', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Office-Token': token }, body: JSON.stringify({ space, ...naming }) });
  if (!response.ok) throw new Error(((await response.json()) as { error?: string }).error ?? 'That could not be saved.');
}
