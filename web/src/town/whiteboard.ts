import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import { type Column, columns } from '../board.ts';
import { Parts } from './parts.ts';
import { BOARD, HOUSE, WALL_THICK } from './plan.ts';

const WIDE = 1536;
const HIGH = Math.round((WIDE * BOARD.h) / BOARD.w);
const PER_COLUMN = 4;
const NOTE = { h: 124, gap: 14, top: 104 } as const;
const PAPER: Readonly<Record<Column['id'], string>> = { needs: '#ffb4a8', doing: '#a9e5c0', done: '#fbe08a' };
const FONT = '"Rubik Variable", system-ui, sans-serif';

/** At most two lines, cut with dots where it does not fit. */
function lines(c: CanvasRenderingContext2D, text: string, wide: number): string[] {
  const out = [''];
  for (const word of text.split(/\s+/)) {
    const longer = `${out.at(-1)} ${word}`.trim();
    if (c.measureText(longer).width <= wide) out[out.length - 1] = longer;
    else if (out.length < 2) out.push(word);
    else { out[1] = `${out[1]}…`; break; }
  }
  return out.map((line) => { let l = line; while (l.length > 2 && c.measureText(l).width > wide) l = `${l.slice(0, -2).trimEnd()}…`; return l; });
}

function paint(c: CanvasRenderingContext2D, all: readonly Column[]): void {
  c.fillStyle = '#fdfdfb'; c.fillRect(0, 0, WIDE, HIGH);
  c.textBaseline = 'alphabetic';
  const wide = WIDE / all.length;
  all.forEach(({ id, name, agents }, i) => {
    const x = i * wide;
    if (i) { c.fillStyle = '#d5dae2'; c.fillRect(x - 2, 30, 4, HIGH - 60); }
    c.fillStyle = '#2a3040'; c.font = `600 44px ${FONT}`; c.fillText(name, x + 30, 70);
    c.fillStyle = '#6b7486'; c.font = `500 38px ${FONT}`; c.textAlign = 'right'; c.fillText(String(agents.length), x + wide - 32, 70); c.textAlign = 'left';
    agents.slice(0, PER_COLUMN).forEach((agent, n) => {
      const y = NOTE.top + n * (NOTE.h + NOTE.gap);
      c.save();
      c.translate(x + wide / 2, y + NOTE.h / 2); c.rotate((((n * 3 + i) % 5) - 2) * 0.006);
      c.shadowColor = '#00000030'; c.shadowBlur = 10; c.shadowOffsetY = 4;
      c.fillStyle = PAPER[id]; c.fillRect(-wide / 2 + 26, -NOTE.h / 2, wide - 52, NOTE.h);
      c.shadowColor = 'transparent';
      c.fillStyle = '#20242e'; c.font = `600 30px ${FONT}`; c.fillText(agent.name, -wide / 2 + 44, -NOTE.h / 2 + 37);
      c.font = `400 25px ${FONT}`;
      lines(c, agent.doing, wide - 90).forEach((line, l) => c.fillText(line, -wide / 2 + 44, -NOTE.h / 2 + 71 + l * 32));
      c.restore();
    });
  });
}

/** A whiteboard on the back wall. Painted again only when something on it changed. */
export function whiteboard(group: T.Group): (agents: readonly Agent[]) => void {
  const z = -HOUSE.d / 2 + WALL_THICK + 0.03;
  const frame = new Parts().box('metal', BOARD.w + 0.1, BOARD.h + 0.1, 0.03, BOARD.x, BOARD.y - BOARD.h / 2 - 0.05, z).box('metal', BOARD.w * 0.6, 0.03, 0.1, BOARD.x, BOARD.y - BOARD.h / 2 - 0.07, z + 0.05).bake(false);
  const el = document.createElement('canvas');
  el.width = WIDE; el.height = HIGH;
  const c = el.getContext('2d')!;
  const map = new T.CanvasTexture(el);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  const face = new T.Mesh(new T.PlaneGeometry(BOARD.w, BOARD.h), new T.MeshStandardMaterial({ map, roughness: 0.35 }));
  face.userData.own = true;
  face.position.set(BOARD.x, BOARD.y, z + 0.018);
  group.add(frame, face);
  let shown: string | null = null;
  return (agents) => {
    const all = columns(agents);
    const key = JSON.stringify(all.map((k) => [k.agents.length, ...k.agents.slice(0, PER_COLUMN).map((a) => [a.name, a.doing])]));
    if (key === shown) return;
    shown = key;
    paint(c, all);
    map.needsUpdate = true;
  };
}
