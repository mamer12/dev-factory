import { useEffect, useRef } from 'react';
import type { Snapshot } from '../../../shared/types.ts';
import { FOODS } from '../foods.ts';
import { folkOf, sayAt } from '../folk.ts';
import { useStore } from '../store.ts';

const upper = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

/** A word with someone who lives in town. What they say about your agents is taken from the records. */
export function Chatter({ talk, snapshot }: { talk: { id: string; turn: number }; snapshot: Snapshot }) {
  const { set } = useStore();
  const folk = folkOf(talk.id);
  const card = useRef<HTMLElement>(null);
  // Whoever came here with the keyboard goes on in the card, and is back in the town after it.
  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    return () => { if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('.stage canvas')?.focus({ preventScroll: true }); };
  }, [talk.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !document.querySelector(':popover-open, dialog[open]')) { e.stopPropagation(); set({ talk: null }); } };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [set]);
  if (!folk) return null;
  const { text, go } = sayAt(folk, snapshot, talk.turn);
  return (
    <section className="chatter" ref={card} tabIndex={-1} aria-label={`Talking to ${folk.who}`} aria-describedby="chatter-words">
      <header><b>{upper(folk.who)}</b><span>Lives in town, not one of your agents</span></header>
      <p role="status" id="chatter-words">{text}</p>
      <div className="actions">
        {go && <button type="button" className="main" onClick={() => set({ talk: null, focus: go.focus })}>{go.label}</button>}
        {folk.sells && FOODS.map((f) => <button type="button" key={f.id} onClick={() => set({ talk: null, meal: { food: f.id, n: Date.now() } })}>{f.name}</button>)}
        <button type="button" onClick={() => set({ talk: { ...talk, turn: talk.turn + 1 } })}><kbd>E</kbd>Tell me more</button>
        <button type="button" onClick={() => set({ talk: null })}>Bye</button>
      </div>
    </section>
  );
}
