import type { Agent } from '../../../shared/types.ts';
import { dice, hash, pick } from './random.ts';

export type Hair = 'cap' | 'side' | 'curly' | 'bun' | 'long' | 'hijab';
export const DESK_TOYS = ['cactus', 'duck', 'football', 'books', 'trophy', 'console', 'lamp', 'globe', 'plant', 'camera'] as const;
export type DeskToy = (typeof DESK_TOYS)[number];

export interface Look {
  shirt: string; trousers: string; skin: string; hair: Hair; hairColor: string;
  glasses: boolean; beard: boolean; headphones: boolean; height: number;
  toys: DeskToy[]; mug: string; seed: number; hat: 'none' | 'party' | 'propeller' | 'bow';
}

const SHIRTS = ['#2f6fed', '#e8467c', '#f59e0b', '#10a37f', '#ff6b4a', '#14b8c4', '#7c5cd6', '#d9480f', '#3b8f3e', '#c2255c', '#1971c2', '#f2b705'];
const SKINS = ['#f0c8a2', '#e6b58c', '#d9a679', '#c99468', '#b57f55', '#8d5b3c'];
const HAIRS = ['#201612', '#2a1c14', '#4a2a18', '#5f3a20', '#17120f', '#6b4a2e'];
const VEILS = ['#0f7c6d', '#c93565', '#2a5be0', '#d08300', '#f3ece0', '#5b4b8a'];

/** A toy that fits the job when the job says something, otherwise chance decides. */
function jobToy(role: string): DeskToy | null {
  if (/review|check|debug|audit|secur/i.test(role)) return 'camera';
  if (/front|design|app|ui/i.test(role)) return 'console';
  if (/back|server|data|db|migrat/i.test(role)) return 'cactus';
  if (/test/i.test(role)) return 'duck';
  if (/doc|scout|explor/i.test(role)) return 'globe';
  return null;
}

const WOMEN = /^(Maryam|Fatima|Ruqaya|Shahad|Dina|Hiba|Rania|Tiba|Lina|Samar|Yasmin|Farah|Nadia|Layla|Aya|Reem|Maha|Dalia|Suha|Amal|Rawan|Zahra|Hala|Ghada|Israa|Muna|Basma|Sura|Nawal|Abeer|Sara|Noor|Zainab|Huda)\b/;

export function lookOf(agent: Pick<Agent, 'id' | 'name' | 'role' | 'rank'>): Look {
  const seed = hash(agent.id + agent.name);
  const roll = dice(seed);
  // The name list is ours, so which names get which hair is only costume, never a claim about a person.
  const dressed = WOMEN.test(agent.name);
  const hair: Hair = dressed ? pick(['bun', 'long', 'hijab', 'curly', 'hijab', 'long'] as const, roll()) : pick(['cap', 'side', 'curly', 'cap', 'side'] as const, roll());
  const first = jobToy(agent.role) ?? pick(DESK_TOYS, roll());
  return {
    shirt: pick(SHIRTS, roll()), trousers: pick(['#33415c', '#4b4453', '#2f4858', '#5a4634'], roll()),
    skin: pick(SKINS, roll()), hair, hairColor: hair === 'hijab' ? pick(VEILS, roll()) : pick(HAIRS, roll()),
    glasses: roll() < 0.3, beard: !dressed && roll() < 0.45, headphones: roll() < 0.25, height: 0.94 + roll() * 0.14,
    toys: [first, pick(DESK_TOYS.filter((t) => t !== first), roll())], mug: pick(SHIRTS, roll()), seed,
    hat: pick(['none', 'party', 'propeller', 'bow', 'none'] as const, roll()),
  };
}
