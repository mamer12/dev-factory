import { useEffect, useRef, useState } from 'react';
import { chooseWorld, enterSpace, prefersStill, useStore } from '../store.ts';
import { startLoop, stats } from './loop.ts';
import type { Time } from './hours.ts';
import { setMood, type Style, wear } from './looks.ts';
import { type Stay, TownView } from './view.ts';
import { Caption } from './Caption.tsx';
import { Chatter } from '../ui/Chatter.tsx';
import { isPage } from '../pages.ts';
import { isTyping } from './walker.ts';

/** Survives a change of look, which builds a new town. */
let stay: Stay | null = null;

/** The town and the few things written over it while you walk. */
export function Town({ look, time }: { look: Style; time: Time }) {
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<TownView | null>(null);
  const { snapshot: live, spaces: known, preview, settingUp, layout, focus, view: camera, light, ride, replay, list, paused, mood, me, dressing, filming, finding, board, parties, talk, meal } = useStore();

  const snapshot = preview?.snapshot ?? live;
  const spaces = preview?.spaces ?? known;
  useEffect(() => { setMood(mood); }, [mood]);
  useEffect(() => {
    const { set } = useStore.getState();
    wear(look, time);
    document.documentElement.dataset.style = look;
    const town = new TownView(host.current!, { onPick: (next) => set({ focus: next }), onSpace: enterSpace, onNear: (near) => set({ near }), onGo: () => set({ hasWalked: true }), onFilmEnd: () => set({ filming: false }), onLift: (lift) => set({ lift }), onBoard: (board) => set({ board }), onFolk: (id) => { const { talk: now } = useStore.getState(); set({ talk: id ? { id, turn: now?.id === id ? now.turn + 1 : 0 } : null }); } }, stay);
    const size = new ResizeObserver(() => { const el = host.current; if (el) town.resize(el.clientWidth, el.clientHeight, useStore.getState().light); });
    size.observe(host.current!);
    const stop = startLoop((seconds) => town.frame(seconds, useStore.getState().paused), town.renderer);
    setView(town);
    return () => { stop(); size.disconnect(); stay = town.where(); town.dispose(); set({ near: null, lift: null, ride: null, talk: null, filming: false }); };
  }, [look, time]);

  useEffect(() => { if (view && snapshot) view.sync({ snapshot, spaces, layout, still: prefersStill.matches, planning: preview !== null }); }, [view, snapshot, spaces, layout, preview]);
  useEffect(() => { view?.leaveRoom(settingUp); }, [view, settingUp]);
  useEffect(() => { view?.dress(camera === 'follow' ? me : null, dressing && camera === 'follow'); view?.setView(camera); }, [view, camera, me, dressing]);
  // Nobody walks on, and arrives somewhere, behind a page.
  useEffect(() => { if (list || finding || board) view?.halt(); }, [view, list, finding, board]);
  useEffect(() => { view?.setFocus(focus); }, [view, focus]);
  useEffect(() => { const el = host.current; if (el) view?.resize(el.clientWidth, el.clientHeight, light); }, [view, light]);
  const isOpen = view !== null && snapshot !== null;
  useEffect(() => { if (isOpen) view?.film(filming); }, [view, isOpen, filming]);
  // Someone who asks for stillness, or pauses, does not want to be flown around.
  useEffect(() => { if (paused && filming) useStore.getState().set({ filming: false }); }, [paused, filming]);
  useEffect(() => {
    if (!filming) return;
    const stop = new AbortController();
    const end = (e: Event): void => {
      if (e instanceof KeyboardEvent && (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Shift')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      useStore.getState().set({ filming: false });
    };
    addEventListener('keydown', end, { signal: stop.signal, capture: true });
    host.current?.addEventListener('pointerdown', end, { signal: stop.signal, capture: true });
    return () => stop.abort();
  }, [filming]);
  useEffect(() => { if (ride) view?.ride(ride.floor); }, [view, ride]);
  useEffect(() => { view?.talkTo(talk?.id ?? null); }, [view, talk]);
  const eaten = useRef(meal?.n);
  useEffect(() => { if (!view || !meal || eaten.current === meal.n) return; eaten.current = meal.n; view.eat(meal.food); }, [view, meal]);
  // A page, another view or an agent's panel ends the chat in the street.
  useEffect(() => { useStore.getState().set({ talk: null }); }, [camera, focus, list, finding, board, dressing]);
  const partied = useRef(parties);
  useEffect(() => {
    if (!view || partied.current === parties) return;
    partied.current = parties;
    view.party();
  }, [view, parties]);
  const shown = useRef(replay?.n);
  useEffect(() => {
    if (!view || !replay || shown.current === replay.n) return;
    shown.current = replay.n;
    view.replay(replay.handover.departmentId, replay.handover.from.id, replay.handover.to.id, replay.handover.kind);
  }, [view, replay]);
  useEffect(() => { stats.wake(); }, [paused, list]);

  return (
    <div className={`stage town ${snapshot ? 'open' : ''}`} ref={host} inert={list || !snapshot}>
      {camera !== 'above' && !filming && <Hud onUse={() => view?.use()} />}
      {!filming && <Caption />}
    </div>
  );
}

function Hud({ onUse }: { onUse: () => void }) {
  const { near, lift, focus, dressing, hasWalked, talk, snapshot, set } = useStore();
  const isTouch = matchMedia('(pointer: coarse)').matches;
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (/^(Key[WASD]|Arrow)/.test(e.code)) set({ hasWalked: true });
      if (e.code !== 'KeyV' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const now = useStore.getState();
      if (now.list || now.finding || isPage(now.focus)) return; // nothing of it would be seen
      chooseWorld({ view: now.view === 'walk' ? 'follow' : 'walk' });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [set]);
  if (focus.level === 'person' || dressing) return null;
  if (talk && snapshot) return <Chatter talk={talk} snapshot={snapshot} />;
  if (lift) {
    return (
      <section className="lift" aria-label="Lift">
        <ol>
          {lift.stops.toReversed().map((s) => (
            <li key={s.floor}>
              <button type="button" autoFocus={s.floor === lift.here} aria-current={s.floor === lift.here ? 'location' : undefined} onClick={() => set({ lift: null, ride: { floor: s.floor, n: Date.now() } })}><i>{s.floor || 'G'}</i>{s.name}</button>
            </li>
          ))}
        </ol>
      </section>
    );
  }
  return (
    <>
      {near && <button type="button" className="use" data-riding={(near.kind === 'thing' && near.isRiding) || undefined} onClick={onUse}><kbd>E</kbd>{near.kind === 'person' ? `Talk to ${near.name}` : near.kind === 'folk' ? `Talk to ${near.who}` : near.kind === 'lift' ? 'Lift' : near.kind === 'board' ? 'Read the whiteboard' : near.kind === 'thing' ? near.label : near.id === 'reception' ? 'Talk to Noor at reception' : 'Look at the deliveries'}</button>}
      {!near && !hasWalked && <p className="hint">{isTouch ? 'Tap' : 'Click'} where you want to go. {isTouch ? 'Drag to look around.' : 'W to walk, the mouse steers, Space to jump.'}</p>}
    </>
  );
}
