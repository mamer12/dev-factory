import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const PEOPLE = [
  'Ali', 'Maryam', 'Mustafa', 'Fatima', 'Yousif', 'Ruqaya', 'Haider', 'Shahad', 'Ahmed', 'Dina', 'Sajjad', 'Hiba',
  'Murtada', 'Rania', 'Laith', 'Tiba', 'Anas', 'Lina', 'Bilal', 'Samar', 'Tariq', 'Yasmin', 'Ziad', 'Farah', 'Firas',
  'Nadia', 'Rami', 'Layla', 'Salam', 'Aya', 'Qasim', 'Reem', 'Jafar', 'Maha', 'Sinan', 'Dalia', 'Waleed', 'Suha',
  'Ibrahim', 'Amal', 'Kareem', 'Rawan', 'Nabil', 'Zahra', 'Usama', 'Hala', 'Faisal', 'Ghada', 'Adnan', 'Israa',
  'Muna', 'Khalid', 'Basma', 'Raed', 'Sura', 'Hamza', 'Nawal', 'Samir', 'Abeer', 'Mazin',
];
const ROBOTS = [
  'Beep', 'Gizmo', 'Sprocket', 'Widget', 'Pixel', 'Bolt', 'Nugget', 'Toggle', 'Zip', 'Biscuit', 'Cog', 'Dot', 'Fidget',
  'Noodle', 'Pogo', 'Rivet', 'Tinker', 'Waffle', 'Blip', 'Chip', 'Ditto', 'Falafel', 'Kubba', 'Mochi', 'Pickle', 'Samoon',
  'Tofu', 'Turbo', 'Wobble', 'Zigzag', 'Button', 'Clementine', 'Doodle', 'Gadget', 'Jelly', 'Muffin', 'Peanut', 'Squeak',
];

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Gives every agent a name once and remembers it, so the same agent is the same person tomorrow. */
export class NameBook {
  readonly #path: string | null;
  #names: Readonly<Record<string, string>>;

  constructor(path: string | null) {
    this.#path = path;
    this.#names = path ? readNames(path) : {};
  }

  /** `taken` holds names already used in the same department, so two colleagues never share one. */
  nameFor(id: string, kind: 'person' | 'robot', taken: ReadonlySet<string>): string {
    const known = this.#names[id];
    if (known && !taken.has(known)) return known;
    const pool = kind === 'person' ? PEOPLE : ROBOTS;
    const start = hash(id) % pool.length;
    const free = pool.map((_, i) => pool[(start + i) % pool.length]!).find((n) => !taken.has(n));
    const name = free ?? `${pool[start]!} ${taken.size + 1}`;
    if (!known) this.#names = { ...this.#names, [id]: name };
    return name;
  }

  save(): void {
    if (!this.#path) return;
    const body = JSON.stringify(this.#names, null, 1);
    if (body === this.#saved) return;
    mkdirSync(dirname(this.#path), { recursive: true });
    writeFileSync(`${this.#path}.tmp`, body);
    renameSync(`${this.#path}.tmp`, this.#path);
    this.#saved = body;
  }

  #saved = '';
}

function readNames(path: string): Record<string, string> {
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof value !== 'object' || value === null) return {};
    return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {}; // first run, or a damaged file: names are only decoration, so start again
  }
}
