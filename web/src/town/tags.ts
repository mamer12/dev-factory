import type * as T from 'three';
import { Vector3 } from 'three';
import { spread, type Place, type Wish } from './spread.ts';

export interface TagInfo { id: string; kind: 'person' | 'house'; text: string; more: string; state: string; at: Vector3; /** 0 is read first. */ rank: number; label: string; mustRead: boolean }
interface Tag { el: HTMLButtonElement; name: HTMLElement; more: HTMLElement; info: TagInfo; wide: number; x: number; y: number; shown: boolean }

const SOLVE_EVERY = 6;
const P = new Vector3();

/** The few names on screen. Plain page elements, so text is sharp and they are real buttons. */
export class Tags {
  readonly root = document.createElement('div');
  readonly #tags = new Map<string, Tag>();
  #places = new Map<string, Place>();
  #frame = 0;

  constructor(readonly onPick: (info: TagInfo) => void) { this.root.className = 'labels'; }

  sync(list: readonly TagInfo[]): void {
    const keep = new Set(list.map((i) => i.id));
    for (const [id, t] of this.#tags) if (!keep.has(id)) { t.el.remove(); this.#tags.delete(id); }
    for (const info of list) {
      const t = this.#tags.get(info.id) ?? this.#make(info);
      if (t.info.text !== info.text || t.info.more !== info.more || t.wide === 0) { t.name.textContent = info.text; t.more.textContent = info.more; t.more.hidden = !info.more; t.wide = 0; }
      if (t.el.dataset.state !== info.state) t.el.dataset.state = info.state;
      if (t.el.ariaLabel !== info.label) t.el.ariaLabel = info.label;
      t.info = info;
    }
  }

  #make(info: TagInfo): Tag {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = info.kind === 'person' ? 'tag' : 'sign';
    el.hidden = true;
    const name = document.createElement('b');
    const more = document.createElement('span');
    el.append(document.createElement('i'), name, more);
    const t: Tag = { el, name, more, info, wide: 0, x: 0, y: 0, shown: false };
    el.onclick = () => this.onPick(t.info);
    this.#tags.set(info.id, t);
    this.root.append(el);
    return t;
  }

  place(camera: T.Camera, w: number, h: number): void {
    for (const t of this.#tags.values()) {
      P.copy(t.info.at).project(camera);
      const shown = P.z < 1 && Math.abs(P.x) < 1.02 && Math.abs(P.y) < 1.02;
      if (shown !== t.shown) { t.shown = shown; t.el.hidden = !shown; }
      if (!shown) continue;
      t.x = (P.x * 0.5 + 0.5) * w; t.y = (0.5 - P.y * 0.5) * h;
      t.el.style.transform = `translate(${Math.round(t.x * 2) / 2}px, ${Math.round(t.y * 2) / 2}px) translate(-50%, -100%)`;
    }
    if (this.#frame++ % SOLVE_EVERY === 0) this.#solve();
  }

  #solve(): void {
    const wishes: Wish[] = [];
    for (const [id, t] of this.#tags) {
      if (!t.shown) continue;
      t.wide ||= t.el.offsetWidth;
      wishes.push({ id, x: t.x, y: t.y, full: t.wide, short: t.wide, rank: t.info.rank, climb: 2, mustRead: t.info.mustRead });
    }
    this.#places = spread(wishes, this.#places);
    for (const [id, place] of this.#places) {
      const t = this.#tags.get(id);
      if (!t) continue;
      t.el.dataset.size = place.size;
      t.el.style.setProperty('--lift', `${place.lift}px`);
    }
  }
}
