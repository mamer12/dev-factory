import { chooseWorld, enterSpace, findAgent, openWardrobe, prefersStill, save, startFilm, useStore, type Quality, type View } from '../store.ts';
import { Cities, Looks, Moods, Times } from './Choices.tsx';

const Glyph = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const GLYPH = {
  find: 'M9 14.500a5.500 5.500 0 1 0 0-11 5.500 5.500 0 0 0 0 11zM13 13l4 4',
  pause: 'M7 5v10M13 5v10', play: 'M7 4.500v11l8.500-5.500z', list: 'M7 5h9M7 10h9M7 15h9M3.500 5h.01M3.500 10h.01M3.500 15h.01',
  office: 'M3 9l7-5 7 5M5 8v8h10V8M9 16v-4h2v4', walk: 'M2.500 10S5.500 5 10 5s7.500 5 7.500 5-3 5-7.500 5-7.500-5-7.500-5zM10 12.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400z', follow: 'M10 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4.500 17c0-3.200 2.400-5.200 5.500-5.200s5.500 2 5.500 5.200', above: 'M10 3l7 4-7 4-7-4zM3 11l7 4 7-4',
  shirt: 'M7 3.500L3 6l1.500 3.500L6 9v7.500h8V9l1.500.500L17 6l-4-2.500a3 3 0 0 1-6 0z',
  view: 'M3 6h7M14 6h3M3 14h3M10 14h7M12 4v4M8 12v4',
};

const VIEWS: readonly { id: View; name: string }[] = [{ id: 'walk', name: 'Walk around, seen with your own eyes' }, { id: 'follow', name: 'Walk around as your character' }, { id: 'above', name: 'See the town from above' }];

export function Bar() {
  const { spaces, space, snapshot, focus, paused, list, view, set, back } = useStore();
  const department = focus.level === 'building' || focus.level === 'place' ? null : snapshot?.departments.find((d) => d.id === (focus.level === 'department' ? focus.id : focus.departmentId));
  const person = focus.level === 'person' ? findAgent(snapshot, focus.id)?.agent : null;
  return (
    <header className="bar">
      <div className="left">
        <div className="switch" role="group" aria-label="Space">
          {spaces.map((s) => <button key={s.id} type="button" aria-pressed={s.id === space} onClick={() => { if (s.id !== space) enterSpace(s.id); }}>{s.name}</button>)}
        </div>
        {department && !list && <button type="button" className="up" onClick={back} aria-label={person ? `Back to ${department.name}` : 'Back to the whole office'}><Glyph d="M12 4.500L6.500 10l5.500 5.500" />{department.name}</button>}
      </div>
      <div className="right">
        <button type="button" title="Find (Ctrl K)" aria-label="Find a project or person" aria-keyshortcuts="Control+K Meta+K" aria-haspopup="dialog" onClick={() => set({ finding: true })}><Glyph d={GLYPH.find} /></button>
        {!list && <div className="views" role="group" aria-label="How you see the town">{VIEWS.map(({ id, name }) => <button key={id} type="button" title={name} aria-label={name} aria-pressed={view === id} onClick={() => chooseWorld({ view: id })}><Glyph d={GLYPH[id]} /></button>)}</div>}
        {!list && view === 'follow' && <button type="button" title="Change your character" aria-label="Change your character" className="roomy" onClick={openWardrobe}><Glyph d={GLYPH.shirt} /></button>}
        {!list && <button type="button" className="roomy" title={paused ? 'Play' : 'Pause'} aria-label={paused ? 'Play motion' : 'Pause motion'} onClick={() => set({ paused: !paused })}><Glyph d={paused ? GLYPH.play : GLYPH.pause} /></button>}
        <button type="button" title={list ? 'Office' : 'List'} aria-label={list ? 'Show the office' : 'Show as a list'} onClick={() => { save('view', list ? 'office' : 'list'); set({ list: !list, ...(focus.level === 'place' && { focus: { level: 'building' as const } }) }); }}><Glyph d={list ? GLYPH.office : GLYPH.list} /></button>
        {!list && <button type="button" title="View" aria-label="View options" popoverTarget="view-menu"><Glyph d={GLYPH.view} /></button>}
      </div>
      <div popover="auto" id="view-menu" className="menu"><Options /></div>
    </header>
  );
}

function Options() {
  const { quality, light, paused, style, set } = useStore();
  return (
    <>
      <Looks at="menu" /><Times at="menu" /><Cities at="menu" /><Moods at="menu" />
      {style === 'story' && !paused && !prefersStill.matches && <button type="button" className="again" onClick={() => { document.getElementById('view-menu')?.hidePopover(); startFilm(); }}>Slow tour to the temple</button>}
      <button type="button" className="again" onClick={() => { document.getElementById('view-menu')?.hidePopover(); openWardrobe(); }}>Change your character</button>
      <button type="button" className="again cramped" onClick={() => set({ paused: !paused })}>{paused ? 'Play motion' : 'Pause motion'}</button>
      <label className="row">Motion
        <select value={quality} onChange={(e) => { const next = e.target.value as Quality; save('quality', next); set({ quality: next }); }}>
          <option value="auto">{light ? 'Automatic (light now)' : 'Automatic'}</option><option value="full">Full</option><option value="light">Light</option>
        </select>
      </label>
      <button type="button" className="again" onClick={() => { document.getElementById('view-menu')?.hidePopover(); set({ settingUp: true, list: false, focus: { level: 'building' } }); }}>Set up again</button>
    </>
  );
}
