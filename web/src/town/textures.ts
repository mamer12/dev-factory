import * as T from 'three';
import { look, worn } from './looks.ts';
import { dice } from './random.ts';
import { isRooms, type RoomsName, roomsMaterial } from './rooms.ts';

/** Surfaces are painted here, so nothing has to be downloaded. Each one tiles every `metres`. */
const SIZE = 512;
type Paint = (c: CanvasRenderingContext2D, roll: () => number) => void;

function canvas(paint: Paint, seed: number, w = SIZE, h = SIZE): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  const c = el.getContext('2d', { willReadFrequently: true })!;
  paint(c, dice(seed));
  return el;
}

/** Fine grain plus soft stains: what makes a flat colour look like a material. */
function grain(c: CanvasRenderingContext2D, roll: () => number, strength: number, stains = 0): void {
  const { width, height } = c.canvas;
  for (let i = 0; i < stains; i++) {
    const x = roll() * width; const y = roll() * height; const r = 30 + roll() * 110;
    const dark = roll() < 0.6;
    for (const [ox, oy] of [[0, 0], [width, 0], [-width, 0], [0, height], [0, -height]] as const) {
      const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, dark ? '#00000016' : '#ffffff14'); g.addColorStop(1, '#00000000');
      c.fillStyle = g; c.fillRect(0, 0, width, height);
    }
  }
  const image = c.getImageData(0, 0, width, height);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (roll() - 0.5) * strength;
    image.data[i]! += n; image.data[i + 1]! += n; image.data[i + 2]! += n;
  }
  c.putImageData(image, 0, 0);
}

const shade = (hex: string, by: number): string => `#${new T.Color(hex).multiplyScalar(by).getHexString()}`;

const brick = (base: string): Paint => (c, roll) => {
  c.fillStyle = `#${new T.Color(base).lerp(new T.Color('#b9b0a4'), 0.5).getHexString()}`; c.fillRect(0, 0, SIZE, SIZE);
  const rows = 16; const cols = 6; const h = SIZE / rows; const w = SIZE / cols;
  for (let r = 0; r < rows; r++) for (let i = -1; i <= cols; i++) {
    const x = (i + (r % 2) / 2) * w;
    const tone = r % 2 && i === cols - 1 ? 0.96 : 0.86 + roll() * 0.22;
    c.fillStyle = shade(base, r % 2 && i === -1 ? 0.96 : tone);
    c.fillRect(x + 1.5, r * h + 1.5, w - 3, h - 3);
  }
  grain(c, roll, 22, 8);
};
const flat = (base: string, strength: number, stains: number): Paint => (c, roll) => { c.fillStyle = base; c.fillRect(0, 0, SIZE, SIZE); grain(c, roll, strength, stains); };
const slabs = (base: string, across: number, line: string): Paint => (c, roll) => {
  const s = SIZE / across;
  for (let x = 0; x < across; x++) for (let y = 0; y < across; y++) { c.fillStyle = shade(base, 0.92 + roll() * 0.14); c.fillRect(x * s, y * s, s, s); }
  grain(c, roll, 22, 12);
  c.strokeStyle = line; c.lineWidth = 3;
  for (let i = 0; i <= across; i++) { c.beginPath(); c.moveTo(i * s, 0); c.lineTo(i * s, SIZE); c.moveTo(0, i * s); c.lineTo(SIZE, i * s); c.stroke(); }
};
const planks = (base: string, count: number): Paint => (c, roll) => {
  const w = SIZE / count;
  for (let i = 0; i < count; i++) {
    c.fillStyle = shade(base, 0.86 + roll() * 0.24); c.fillRect(i * w, 0, w, SIZE);
    c.save(); c.beginPath(); c.rect(i * w, 0, w, SIZE); c.clip();
    for (let k = 0; k < 16; k++) {
      const x = i * w + roll() * w; const sway = (roll() - 0.5) * 8;
      c.strokeStyle = roll() < 0.7 ? '#3a200c1c' : '#fff3dc14'; c.lineWidth = 0.6 + roll() * 1.8;
      c.beginPath(); c.moveTo(x, 0); c.bezierCurveTo(x + sway, SIZE / 3, x - sway, (SIZE * 2) / 3, x, SIZE); c.stroke();
    }
    c.restore();
    c.fillStyle = '#2a170a66'; c.fillRect(i * w, 0, 1.5, SIZE); c.fillRect(i * w, roll() * SIZE, w, 1.5);
  }
  grain(c, roll, 10);
};
/** One leafy twig on nothing, for the trees. */
const twig: Paint = (c, roll) => {
  c.clearRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 210; i++) {
    const a = roll() * Math.PI * 2; const r = Math.sqrt(roll()) * 205;
    c.save();
    c.translate(SIZE / 2 + Math.cos(a) * r, SIZE / 2 + Math.sin(a) * r); c.rotate(roll() * Math.PI * 2);
    c.fillStyle = `hsl(${84 + roll() * 26} ${38 + roll() * 18}% ${24 + roll() * 22}%)`;
    c.beginPath(); c.ellipse(0, 0, 24 + roll() * 10, 10 + roll() * 5, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#ffffff20'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(-22, 0); c.lineTo(22, 0); c.stroke();
    c.restore();
  }
};
const weave = (base: string): Paint => (c, roll) => {
  c.fillStyle = base; c.fillRect(0, 0, SIZE, SIZE);
  for (let x = 0; x < SIZE; x += 4) for (let y = 0; y < SIZE; y += 4) { c.fillStyle = (x + y) % 8 ? '#ffffff10' : '#00000018'; c.fillRect(x, y, 3, 3); }
  grain(c, roll, 22);
};
const ceiling: Paint = (c, roll) => {
  c.fillStyle = '#eeece6'; c.fillRect(0, 0, SIZE, SIZE); grain(c, roll, 10);
  for (let i = 0; i < 500; i++) { c.fillStyle = '#00000018'; c.fillRect(roll() * SIZE, roll() * SIZE, 2, 2); }
  c.strokeStyle = '#c9c7c1'; c.lineWidth = 5; c.strokeRect(0, 0, SIZE, SIZE);
};

/** Rough stone: chips, dark pores and a little moss. */
const stones: Paint = (c, roll) => {
  c.fillStyle = '#a39e92'; c.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 900; i++) {
    const r = 2 + roll() * 15;
    c.fillStyle = `${['#ffffff', '#4c4a44', '#7c7a70', '#6f7d55'][Math.floor(roll() * 4)]!}${roll() < 0.4 ? '2b' : '18'}`;
    c.beginPath(); c.ellipse(roll() * SIZE, roll() * SIZE, r, r * (0.4 + roll() * 0.6), roll() * 3, 0, Math.PI * 2); c.fill();
  }
  grain(c, roll, 46, 16);
};
/** Copper that has stood in the rain for a hundred years: green, with brown where water runs. */
const patina: Paint = (c, roll) => {
  c.fillStyle = '#5fa08e'; c.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 260; i++) {
    const [x, w, long] = [roll() * SIZE, 2 + roll() * 16, 60 + roll() * 380];
    c.fillStyle = `${['#8fc9b4', '#3f7a6e', '#8a5a3a', '#a8dcc8', '#6b4630'][Math.floor(roll() * 5)]!}22`;
    const y = roll() * SIZE;
    c.fillRect(x, y, w, long); c.fillRect(x, y - SIZE, w, long);
  }
  // Standing seams between the sheets.
  for (let i = 0; i < 5; i++) { const x = (i * SIZE) / 5; c.fillStyle = '#23463f'; c.fillRect(x, 0, 5, SIZE); c.fillStyle = '#b5e2d0'; c.fillRect(x + 5, 0, 5, SIZE); }
  grain(c, roll, 18, 14);
};
/** Rows of round tiles, seen by the light only. */
const tiles: Paint = (c) => {
  for (let x = 0; x < SIZE; x++) { const t = ((x / SIZE) * 4) % 1; const h = Math.round(60 + 195 * Math.sqrt(Math.max(0, 1 - ((t - 0.5) * 2.1) ** 2))); c.fillStyle = `rgb(${h} ${h} ${h})`; c.fillRect(x, 0, 1, SIZE); }
  c.fillStyle = '#00000070'; for (let i = 0; i < 4; i++) c.fillRect(0, (i * SIZE) / 4, SIZE, 12);
};

interface Surface { paint: Paint; metres: number; rough: number; metal?: number; /** How strongly it mirrors the sky. */ shine?: number; bump?: number }
const SURFACES = {
  brickRed: { paint: brick('#9a4a35'), metres: 1.5, rough: 0.92, bump: 1.4 },
  brickSand: { paint: brick('#c9a878'), metres: 1.5, rough: 0.92, bump: 1.4 },
  concrete: { paint: slabs('#a9a7a1', 2, '#77756f'), metres: 4.8, rough: 0.88, bump: 0.8 },
  render: { paint: flat('#e9e2d3', 16, 20), metres: 4, rough: 0.94, bump: 0.5 },
  darkPanel: { paint: planks('#3c4248', 6), metres: 2.4, rough: 0.6, metal: 0.35, bump: 0.6 },
  asphalt: { paint: flat('#4a4b4e', 40, 9), metres: 4, rough: 0.96, bump: 1 },
  paving: { paint: slabs('#b3aea4', 4, '#8a857b'), metres: 2.4, rough: 0.93, bump: 0.9 },
  grass: { paint: flat('#5d7a3a', 58, 10), metres: 5, rough: 1, bump: 1.6 },
  plaster: { paint: flat('#f1e7d6', 6, 0), metres: 3, rough: 0.95 },
  floorWood: { paint: planks('#b98a5a', 5), metres: 1.1, rough: 0.55, bump: 0.3 },
  deskWood: { paint: planks('#8f6238', 3), metres: 1, rough: 0.5, bump: 0.2 },
  carpet: { paint: weave('#8c8378'), metres: 1.2, rough: 1, bump: 0.6 },
  clothTeal: { paint: weave('#1f7f78'), metres: 0.5, rough: 1, bump: 0.6 }, clothCoral: { paint: weave('#d9583f'), metres: 0.5, rough: 1, bump: 0.6 },
  clothSun: { paint: weave('#dfa126'), metres: 0.5, rough: 1, bump: 0.6 }, clothBlue: { paint: weave('#2f5fb3'), metres: 0.5, rough: 1, bump: 0.6 },
  clothPlum: { paint: weave('#7b3f73'), metres: 0.5, rough: 1, bump: 0.6 }, clothLeaf: { paint: weave('#5c8a3a'), metres: 0.5, rough: 1, bump: 0.6 },
  ceiling: { paint: ceiling, metres: 1.2, rough: 1 },
  oldStone: { paint: stones, metres: 1.6, rough: 0.96, bump: 2.6 },
  copper: { paint: patina, metres: 2.2, rough: 0.52, metal: 0.55, bump: 0.5, shine: 2 },
  bark: { paint: flat('#5a4433', 70, 20), metres: 0.8, rough: 1, bump: 2 },
} satisfies Record<string, Surface>;
export type SurfaceName = keyof typeof SURFACES;

const PLAIN = {
  metal: { color: '#8e949a', roughness: 0.35, metalness: 0.9 }, blackMetal: { color: '#1f2226', roughness: 0.45, metalness: 0.6 },
  whitePlastic: { color: '#e8e8e6', roughness: 0.4, metalness: 0 }, blackPlastic: { color: '#191b1e', roughness: 0.5, metalness: 0 },
  whitePaint: { color: '#e9e7df', roughness: 0.75, metalness: 0 }, yellowPaint: { color: '#e0b13a', roughness: 0.75, metalness: 0 },
  leaves: { color: '#4c7434', roughness: 0.95, metalness: 0 }, leavesDark: { color: '#35582a', roughness: 0.95, metalness: 0 },
  blossomPale: { color: '#ffe3e6', roughness: 0.95, metalness: 0 }, roofTile: { color: '#4a5a70', roughness: 0.8, metalness: 0 },
  terracotta: { color: '#a65f3e', roughness: 0.9, metalness: 0 }, ceramic: { color: '#f3f1ec', roughness: 0.2, metalness: 0 },
  wallTeal: { color: '#2b8f86', roughness: 0.92, metalness: 0 }, wallCoral: { color: '#e2725b', roughness: 0.92, metalness: 0 }, wallSun: { color: '#e9b44c', roughness: 0.92, metalness: 0 },
  wallBlue: { color: '#4675c0', roughness: 0.92, metalness: 0 }, wallPlum: { color: '#8f5a88', roughness: 0.92, metalness: 0 }, wallLeaf: { color: '#7ba05b', roughness: 0.92, metalness: 0 },
  blossom: { color: '#d9788c', roughness: 0.95, metalness: 0 },
  gold: { color: '#e8b04a', roughness: 0.26, metalness: 1, envMapIntensity: 2.4, emissive: '#7a4a10', emissiveIntensity: 0.35 },
  leather: { color: '#5d3a26', roughness: 0.5, metalness: 0 }, brass: { color: '#b89150', roughness: 0.3, metalness: 0.9 },
} satisfies Record<string, T.MeshStandardMaterialParameters>;
const GLOW = { lamp: '#fff1d0', panel: '#fffaf0', warmRoom: '#ffd9a0', signal: '#7fd1a8' } as const;
export type MaterialName = SurfaceName | keyof typeof PLAIN | keyof typeof GLOW | 'glass' | 'darkRoom' | 'foliage' | 'pool' | 'contact' | RoomsName;

const made = new Map<string, T.Material>();
const metresOf = (name: MaterialName): number => (name in SURFACES ? SURFACES[name as SurfaceName].metres : 1);

/** The round light under a street lamp. */
function poolOfLight(): T.Material {
  const map = new T.CanvasTexture(canvas((c) => {
    const g = c.createRadialGradient(64, 64, 2, 64, 64, 64);
    // Fades out softly, so the light has no rim.
    for (let i = 0; i <= 12; i++) { const r = i / 12; g.addColorStop(r, `#${new T.Color('#ffcf8a').multiplyScalar((1 - r * r) ** 3).getHexString(T.LinearSRGBColorSpace)}`); }
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  }, 1, 128, 128));
  return new T.MeshBasicMaterial({ map, blending: T.AdditiveBlending, transparent: true, opacity: 0.6, depthWrite: false, fog: false });
}

/** Where something stands on the ground it is a little darker, also where the sun does not reach. */
function contactShadow(): T.Material {
  const map = new T.CanvasTexture(canvas((c) => {
    const g = c.createRadialGradient(64, 64, 4, 64, 64, 64);
    for (let i = 0; i <= 10; i++) { const r = i / 10; g.addColorStop(r, `rgb(40 34 48 / ${(0.55 * (1 - r) ** 1.8).toFixed(3)})`); }
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  }, 1, 128, 128));
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}

/** The colours of the room behind a window, so it matches what you find when you walk in. */
export interface Inside { accent: MaterialName; floor: MaterialName }
const PLAIN_FLOOR: Readonly<Partial<Record<MaterialName, string>>> = { paving: '#b3aea4', carpet: '#8c8378', floorWood: '#a87d52' };
const colorOf = (name: MaterialName, other: string): string => look().palette?.[name] ?? PLAIN_FLOOR[name] ?? (name in PLAIN ? PLAIN[name as keyof typeof PLAIN].color : other);

function make(name: MaterialName, inside: Inside): T.Material {
  if (name === 'pool') return poolOfLight();
  if (name === 'contact') return contactShadow();
  const { palette, night, land } = look();
  if (isRooms(name)) {
    const accent = name === 'cityRooms' && !palette ? '#8d9aa6' : colorOf(inside.accent, '#c98a72');
    return roomsMaterial(name, look(), { wall: colorOf('plaster', '#efe6d6'), accent, floor: colorOf(inside.floor, '#a87d52'), desk: colorOf('deskWood', '#7d5531'), frame: colorOf('darkPanel', '#23272c') });
  }
  if (palette && name === 'glass') return new T.MeshStandardMaterial({ color: '#dff3ff', roughness: 0.1, transparent: true, opacity: 0.2, depthWrite: false });
  if (night && name === 'darkRoom') return new T.MeshStandardMaterial({ color: land === 'story' ? '#6b6788' : palette ? '#38458a' : '#1a2140', roughness: 0.2, metalness: palette ? 0 : 0.3 });
  if (name === 'roofTile' && palette?.roofTile) {
    const rows = new T.CanvasTexture(canvas(tiles, 5));
    rows.wrapS = rows.wrapT = T.RepeatWrapping;
    rows.anisotropy = 8;
    return new T.MeshStandardMaterial({ color: palette.roofTile, bumpMap: rows, bumpScale: 5, roughness: 0.62 });
  }
  const plain = palette?.[name];
  if (plain) return new T.MeshStandardMaterial({ color: plain, roughness: name === 'darkRoom' ? 0.35 : 0.82 });
  if (name === 'glass') return new T.MeshStandardMaterial({ color: '#cfe0e6', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.22, envMapIntensity: 1.6, depthWrite: false });
  if (name === 'foliage') {
    const map = new T.CanvasTexture(canvas(twig, 77));
    map.colorSpace = T.SRGBColorSpace;
    return new T.MeshStandardMaterial({ map, alphaTest: 0.45, side: T.DoubleSide, roughness: 0.9 });
  }
  if (name === 'darkRoom') return new T.MeshStandardMaterial({ color: '#20262d', roughness: 0.25, metalness: 0.2 });
  if (name === 'lamp' && !night && land === 'city') return new T.MeshStandardMaterial({ color: '#ece7da', roughness: 0.4 });
  if (name in GLOW) return new T.MeshBasicMaterial({ color: GLOW[name as keyof typeof GLOW], toneMapped: look().bloom > 0 });
  if (name in PLAIN) return new T.MeshStandardMaterial(PLAIN[name as keyof typeof PLAIN]);
  const s: Surface = SURFACES[name as SurfaceName];
  const map = new T.CanvasTexture(canvas(s.paint, name.length * 977 + name.charCodeAt(0)));
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return new T.MeshStandardMaterial({ map, envMapIntensity: s.shine ?? 1, bumpMap: s.bump ? map : null, bumpScale: s.bump ?? 0, roughness: s.rough, metalness: s.metal ?? 0 });
}

export function material(name: MaterialName, inside: Inside = { accent: 'wallBlue', floor: 'floorWood' }): T.Material {
  const key = `${worn()}.${name}${isRooms(name) ? `.${inside.accent}.${inside.floor}` : ''}`;
  const known = made.get(key) ?? make(name, inside);
  made.set(key, known);
  return known;
}

/** Lays texture coordinates out in metres, so bricks are brick-sized on every wall. */
export function layOut(g: T.BufferGeometry, name: MaterialName): void {
  const { position, normal } = g.attributes as { position: T.BufferAttribute; normal: T.BufferAttribute };
  const m = metresOf(name);
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const [nx, ny, nz] = [Math.abs(normal.getX(i)), Math.abs(normal.getY(i)), Math.abs(normal.getZ(i))];
    const flatDown = ny > nx && ny > nz;
    uv[i * 2] = (flatDown || nz >= nx ? x : z) / m;
    uv[i * 2 + 1] = (flatDown ? z : y) / m;
  }
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
}

/** A painted sign with real lettering. Text is drawn as pixels, so nothing in a name can run. */
export function signTexture(text: string, ink: string, back: string | null, w = 1024, h = 160): T.CanvasTexture {
  const el = canvas((c) => {
    if (back) { c.fillStyle = back; c.fillRect(0, 0, w, h); }
    let size = h * 0.62;
    const font = (): void => { c.font = `600 ${size}px "Rubik Variable", system-ui, sans-serif`; };
    font();
    const wide = c.measureText(text).width;
    if (wide > w * 0.9) { size *= (w * 0.9) / wide; font(); }
    c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + size * 0.04);
  }, 1, w, h);
  const texture = new T.CanvasTexture(el);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Bold shapes for the walls: suns, hills, tea and the odd cat. */
export function artTexture(seed: number, colors: readonly string[]): T.CanvasTexture {
  const el = canvas((c, roll) => {
    const [paper, a, b, d] = colors as [string, string, string, string];
    c.fillStyle = paper; c.fillRect(0, 0, 384, 512);
    const kind = seed % 4;
    if (kind === 0) {
      c.fillStyle = a; c.beginPath(); c.arc(210, 170, 95, 0, Math.PI * 2); c.fill();
      [b, d, a].forEach((color, i) => { c.fillStyle = color; c.beginPath(); c.moveTo(0, 512); c.lineTo(0, 300 + i * 65); c.bezierCurveTo(120, 210 + i * 80, 230, 420 + i * 20, 384, 290 + i * 75); c.lineTo(384, 512); c.fill(); });
    } else if (kind === 1) {
      // A cat, looking unimpressed.
      c.fillStyle = b; c.beginPath(); c.ellipse(192, 400, 115, 170, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(192, 210, 92, 0, Math.PI * 2); c.fill();
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(192 + s * 88, 190); c.lineTo(192 + s * 78, 78); c.lineTo(192 + s * 20, 132); c.fill(); }
      c.fillStyle = paper; for (const s of [-1, 1]) { c.beginPath(); c.arc(192 + s * 36, 205, 19, 0, Math.PI); c.fill(); }
      c.fillStyle = a; c.beginPath(); c.moveTo(181, 238); c.lineTo(203, 238); c.lineTo(192, 250); c.fill();
    } else if (kind === 2) {
      // A glass of tea with steam.
      c.fillStyle = a; c.beginPath(); c.moveTo(120, 220); c.bezierCurveTo(165, 300, 100, 340, 135, 410); c.lineTo(249, 410); c.bezierCurveTo(284, 340, 219, 300, 264, 220); c.fill();
      c.fillStyle = d; c.beginPath(); c.ellipse(192, 425, 125, 20, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = b; c.lineWidth = 11; c.lineCap = 'round';
      for (const x of [160, 192, 224]) { c.beginPath(); c.moveTo(x, 185); c.bezierCurveTo(x + 28, 150, x - 28, 115, x, 75); c.stroke(); }
    } else for (let i = 0; i < 24; i++) { c.fillStyle = [a, b, d][Math.floor(roll() * 3)]!; const x = (i % 4) * 96; const y = Math.floor(i / 4) * 86; c.beginPath(); c.moveTo(x, y); c.arc(x, y, 86, 0, Math.PI / 2); c.fill(); }
  }, seed, 384, 512);
  const texture = new T.CanvasTexture(el);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** What is on a computer screen: soft lines, never real content. */
export function screenTexture(seed: number): T.CanvasTexture {
  const el = canvas((c, roll) => {
    c.fillStyle = '#16202c'; c.fillRect(0, 0, 256, 144);
    c.fillStyle = '#223040'; c.fillRect(0, 0, 44, 144);
    for (let y = 12; y < 136; y += 9) {
      let x = 54 + Math.floor(roll() * 3) * 10;
      while (x < 200 && roll() < 0.8) { const long = 10 + roll() * 38; c.fillStyle = ['#7fb2e5', '#8fd0a8', '#e2c07a', '#8b98a8'][Math.floor(roll() * 4)]!; c.fillRect(x, y, long, 4); x += long + 6; }
    }
  }, seed, 256, 144);
  const texture = new T.CanvasTexture(el);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}
