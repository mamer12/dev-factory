import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { prefersStill, useStore } from './store.ts';
import { isPage } from './pages.ts';
import { type Time, timeNow } from './town/hours.ts';
import type { Style } from './town/looks.ts';
import { BackOffice } from './ui/BackOffice.tsx';
import { Bar } from './ui/Bar.tsx';
import { Board } from './ui/Board.tsx';
import { Brief } from './ui/Brief.tsx';
import { Chats } from './ui/Chats.tsx';
import { Character } from './ui/Character.tsx';
import { Deliveries } from './ui/Deliveries.tsx';
import { Dock } from './ui/Dock.tsx';
import { Finder } from './ui/Finder.tsx';
import { Handovers } from './ui/Handovers.tsx';
import { Ideas } from './ui/Ideas.tsx';
import { Knocks } from './ui/Knocks.tsx';
import { List } from './ui/List.tsx';
import { Mail } from './ui/Mail.tsx';
import { Panel } from './ui/Panel.tsx';
import { Reminders } from './ui/Reminders.tsx';
import { RoomGuard } from './ui/RoomGuard.tsx';
import { Routines } from './ui/Routines.tsx';
import { Setup } from './ui/Setup.tsx';

/** Morning, evening and night come by themselves while the page is open. */
const CLOCK_MS = 30_000;
function useHour(): Time {
  const { time } = useStore();
  const [, look] = useState(0);
  useEffect(() => {
    if (time !== 'clock') return;
    const t = setInterval(() => look((n) => n + 1), CLOCK_MS);
    return () => clearInterval(t);
  }, [time]);
  return timeNow(time);
}

const Town = lazy(() => import('./town/Town.tsx').then((m) => ({ default: m.Town })));

/** Without WebGL the list still shows everything. */
class SceneGuard extends Component<{ children: ReactNode }> {
  override state = { broken: false };
  static getDerivedStateFromError(): { broken: boolean } { return { broken: true }; }
  override componentDidCatch(error: unknown): void {
    console.error('[scene]', error);
    useStore.getState().set({ list: true, trouble: 'The 3D view could not start on this computer, so here is the list.' });
  }
  override render(): ReactNode { return this.state.broken ? null : this.props.children; }
}

/** Building a town takes a moment, so arrow keys can run through the looks before one is built. */
const SETTLE_MS = 250;
function useSettled<V>(value: V): V {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = setTimeout(() => setSettled(value), SETTLE_MS); return () => clearTimeout(t); }, [value]);
  return settled;
}

/** Only seen when you reach it with the keyboard. Any key or click ends the tour too. */
function EndTour() {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
    return () => { requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-label="View options"]')?.focus({ preventScroll: true })); };
  }, []);
  return <button ref={button} type="button" className="end-tour" onClick={() => useStore.getState().set({ filming: false })}>End the tour</button>;
}

export function App() {
  const { list, trouble, snapshot, space, spaces, style, settingUp, focus, dressing, filming, light, quality } = useStore();
  const hour = useHour();
  const built = useSettled(`${style}.${hour}`);
  const [builtLook, builtHour] = built.split('.') as [Style, Time];
  const onPage = isPage(focus);
  const at = `${space}.${list}.${JSON.stringify(focus)}`;
  const look = spaces.find((s) => s.id === space)?.look ?? 'tower';

  // Solid panels only when you chose the lighter mode. A busy moment just blurs less, or the glass would come and go.
  useEffect(() => {
    const page = document.documentElement;
    page.toggleAttribute('data-solid', quality === 'light');
    page.toggleAttribute('data-busy', light && quality !== 'light');
  }, [light, quality]);

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
        e.preventDefault();
        if (useStore.getState().settingUp) return;
        useStore.getState().set({ finding: !useStore.getState().finding });
        return;
      }
      if (e.key !== 'Escape' || document.querySelector(':popover-open, dialog[open]')) return;
      if (e.target instanceof HTMLTextAreaElement) e.target.blur();
      else if (useStore.getState().dressing) useStore.getState().set({ dressing: false });
      else if (useStore.getState().lift) useStore.getState().set({ lift: null });
      else useStore.getState().back();
    };
    const still = (): void => useStore.getState().set({ paused: prefersStill.matches });
    addEventListener('keydown', key);
    prefersStill.addEventListener('change', still);
    return () => { removeEventListener('keydown', key); prefersStill.removeEventListener('change', still); };
  }, []);

  return (
    <div className={`app ${look}`} data-style={style} data-filming={filming || undefined}>
      <SceneGuard><Suspense fallback={null}><Town key={built} look={builtLook} time={builtHour} /></Suspense></SceneGuard>
      {settingUp ? <Setup /> : (
        <>
          <RoomGuard at={at}>{list && !onPage && <List />}</RoomGuard>
          <Bar />
          {!list && !onPage && !dressing && <Handovers />}
          {!dressing && (!list || (focus.level === 'place' && focus.id === 'reception')) && <Brief />}
          <RoomGuard at={at}>
            <Panel />
            <Character />
            <Deliveries />
            <BackOffice key={space} />
            <Ideas />
            <Mail key={`${space}.mail`} />
            <Chats />
            <Routines key={`${space}.routines`} />
          </RoomGuard>
          <div className="notices"><Knocks /><Reminders /></div>
          <Dock />
          <Finder />
          <Board />
        </>
      )}
      {filming && <EndTour />}
      {trouble && <p className="trouble" role="status">{trouble}</p>}
      {!snapshot && !trouble && !settingUp && <p className="opening" role="status">Opening the office…</p>}
    </div>
  );
}
