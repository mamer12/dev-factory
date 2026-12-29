import { useEffect, type ReactNode } from 'react';
import { look, useStore } from '../store.ts';
import type { Hair } from '../town/costume.ts';
import { HAIR_COLORS, HAIRS, type Hat, HATS, type Me, OUTFITS, SHORTEST, SKINS, surprise, TALLEST, TROUSERS } from '../town/me.ts';
import { BODIES, isWoman } from '../town/wardrobe.ts';
import { useFocusTrip } from './focus.ts';

const HAIR_NAMES: Readonly<Record<Hair, string>> = { cap: 'Short', side: 'Swept', curly: 'Curly', bun: 'Bun', long: 'Long', hijab: 'Hijab' };
const HAT_NAMES: Readonly<Record<Hat, string>> = { none: 'Nothing', cap: 'Cap', party: 'Party hat', crown: 'Crown' };
const PER_ROW = 5;

/** Your own character, changed while you look at it. */
export function Character() {
  const { dressing, me, style, focus, list, view, set } = useStore();
  const heading = useFocusTrip(dressing ? 'character' : null);
  // Going somewhere else, or to someone, closes the wardrobe. So does a view without you in it.
  const isBusy = focus.level === 'person' || focus.level === 'place' || list || view !== 'follow';
  useEffect(() => { if (dressing && isBusy) set({ dressing: false }); }, [dressing, isBusy, set]);
  if (!dressing) return null;
  const change = (part: Partial<Me>): void => look({ ...me, ...part });
  const isReal = style === 'real';
  return (
    <aside className="panel character" aria-label="Your character">
      <button type="button" className="close" onClick={() => set({ dressing: false })}>Done</button>
      <h2 ref={heading} tabIndex={-1}>Your character</h2>
      {isReal ? (
        <fieldset className="faces"><legend>Who you are</legend>
          {BODIES.map((body, i) => (
            <label key={body}><input type="radio" name="body" checked={me.body === i} onChange={() => change({ body: i })} aria-label={`${isWoman(body) ? 'Woman' : 'Man'} ${i + 1}${body.startsWith('Business') ? ', dressed for the office' : ''}`} />
              <i aria-hidden="true" style={{ backgroundPosition: `${((i % PER_ROW) / (PER_ROW - 1)) * 100}% ${(Math.floor(i / PER_ROW) / (Math.ceil(BODIES.length / PER_ROW) - 1)) * 100}%` }} /></label>
          ))}
        </fieldset>
      ) : (
        <>
          <Chips legend="Hair" name="hair" all={['', ...HAIRS] as const} chosen={me.hair} text={(h) => (h ? HAIR_NAMES[h] : 'Their own')} choose={(hair) => change({ hair })} />
          <Colours legend={me.hair === 'hijab' ? 'Hijab colour' : 'Hair colour'} name="hair-colour" all={HAIR_COLORS} chosen={me.hairColor} choose={(hairColor) => change({ hairColor })} usual />
          <Colours legend="Skin" name="skin" all={SKINS} chosen={me.skin} choose={(skin) => change({ skin })} usual />
        </>
      )}
      <Colours legend="Clothes" name="outfit" all={OUTFITS} chosen={me.outfit} choose={(outfit) => change({ outfit })} usual />
      {!isReal && <Colours legend="Trousers" name="trousers" all={TROUSERS} chosen={me.trousers} choose={(trousers) => change({ trousers })} usual />}
      <Chips legend="On your head" name="hat" all={HATS} chosen={me.hat} text={(h) => HAT_NAMES[h]} choose={(hat) => change({ hat })}>
        <label className="also"><input type="checkbox" checked={me.glasses} onChange={() => change({ glasses: !me.glasses })} />Glasses</label>
        <label className="also"><input type="checkbox" checked={me.headphones} onChange={() => change({ headphones: !me.headphones })} />Headphones</label>
      </Chips>
      <label className="tall">Height
        <input type="range" min={SHORTEST} max={TALLEST} step={0.02} value={me.height} aria-valuetext={`${Math.round(me.height * 100)} percent`} onChange={(e) => change({ height: Number(e.target.value) })} />
      </label>
      <button type="button" className="surprise" onClick={() => look(surprise())}>Surprise me</button>
    </aside>
  );
}

function Chips<V extends string>({ legend, name, all, chosen, text, choose, children }: { legend: string; name: string; all: readonly V[]; chosen: string; text: (v: V) => string; choose: (v: V) => void; children?: ReactNode }) {
  return (
    <fieldset className="chips"><legend>{legend}</legend>
      {all.map((v) => <label key={v}><input type="radio" name={name} checked={chosen === v} onChange={() => choose(v)} />{text(v)}</label>)}
      {children}
    </fieldset>
  );
}

const COLOUR_NAMES: Readonly<Record<string, string>> = {
  '#2f6fed': 'Blue', '#0f9d8a': 'Teal', '#3b8f3e': 'Green', '#e0a100': 'Yellow', '#e2592f': 'Orange', '#d63a6a': 'Pink', '#7a56cf': 'Purple', '#5b6472': 'Grey', '#f1efe9': 'White',
  '#33415c': 'Navy', '#23262e': 'Black', '#5a4634': 'Brown', '#2f5b52': 'Dark green', '#8a8f99': 'Light grey', '#c9b48c': 'Sand',
  '#f5d3b3': 'Very light', '#e6b58c': 'Light', '#d09a6c': 'Medium', '#b57f55': 'Tan', '#8d5b3c': 'Dark', '#5e3b28': 'Very dark',
  '#17120f': 'Black', '#4a2a18': 'Dark brown', '#8a5a2e': 'Light brown', '#d6a94a': 'Blond', '#b8462a': 'Red', '#c9ccd2': 'Silver', '#0f7c6d': 'Teal', '#c93565': 'Pink', '#2a5be0': 'Blue',
};

function Colours({ legend, name, all, chosen, choose, usual = false }: { legend: string; name: string; all: readonly string[]; chosen: string; choose: (v: string) => void; /** Offers what the character came with. */ usual?: boolean }) {
  return (
    <fieldset className="colours"><legend>{legend}</legend>
      {usual && <label title="Their own"><input type="radio" name={name} checked={chosen === ''} onChange={() => choose('')} aria-label="Their own" /><i className="own" aria-hidden="true" /></label>}
      {all.map((c) => <label key={c} title={COLOUR_NAMES[c]}><input type="radio" name={name} checked={chosen === c} onChange={() => choose(c)} aria-label={COLOUR_NAMES[c]} /><i aria-hidden="true" style={{ background: c }} /></label>)}
    </fieldset>
  );
}
