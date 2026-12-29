import { useEffect, useState } from 'react';
import type { Department } from '../../../shared/types.ts';
import { useStore } from '../store.ts';

const SHOWN_MS = 5200;

/** One line that is true right now. The story is what your agents really do. */
export function lineFor({ agents }: Pick<Department, 'agents'>): string {
  const count = (state: string): number => agents.filter((a) => a.state === state).length;
  const [busy, asks] = [count('working'), count('needs_you')];
  if (asks) return asks === 1 ? 'Someone here is waiting for you.' : `${asks} people here are waiting for you.`;
  if (busy) return busy === 1 ? 'One lamp is lit. Someone is still at work.' : `${busy} people are at work.`;
  return agents.length ? 'All is quiet. The tea is still warm.' : 'Nobody has moved in yet.';
}

/** The name of a place, written over the picture for a moment when you come in. Only in the calm town. */
export function Caption() {
  const { snapshot, focus, style } = useStore();
  const [shown, setShown] = useState<{ id: string; name: string; line: string } | null>(null);
  const id = focus.level === 'department' ? focus.id : null;
  const here = snapshot?.departments.find((d) => d.id === id);
  useEffect(() => {
    if (style !== 'story' || !here) { setShown(null); return; }
    setShown({ id: here.id, name: here.name, line: lineFor(here) });
    const over = setTimeout(() => setShown(null), SHOWN_MS);
    return () => clearTimeout(over);
    // Only a new place is a new page of the story, not every change inside it.
  }, [style, here?.id]);
  return shown && <p className="caption" key={shown.id} role="status"><b>{shown.name}</b><span>{shown.line}</span></p>;
}
