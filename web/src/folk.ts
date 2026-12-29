import type { Focus } from './store.ts';
import type { Snapshot } from '../../shared/types.ts';
import { isActive } from './active.ts';
import { shelves } from './parcels.ts';

/** People who live in town. They are nobody's agents, so they go by what they do and never by a name. */
export interface Folk { id: string; who: string; hello: string; lines: readonly string[]; sells?: boolean }
export const FOLK: readonly [Folk, ...Folk[]] = [
  { id: 'seller', who: 'the tea seller', sells: true, hello: 'Eat something. It is on the house. The house is a cart.', lines: [
    'The first tea is for thirst. The second is for the news. Nobody has ever stopped at two.',
    'I do not do deadlines. Tea is ready when it is ready.',
    'Someone once asked for the wifi password. I gave them bread.',
  ] },
  { id: 'gardener', who: 'the gardener', hello: 'Careful, the grass is new. Well, new since spring.', lines: [
    'I gave the big tree a deadline. It grew when it wanted to.',
    'The cat dug up my best flower bed. We are not speaking.',
    'People ask me how to make things grow faster. I hand them a watering can and wait.',
  ] },
  { id: 'carrier', who: 'the letter carrier', hello: 'No letter for you today. I checked twice.', lines: [
    'Hardly anyone writes letters now. Mostly I deliver my opinion.',
    'I have walked this street four thousand times. The cat still thinks I am new.',
    'Third pair of shoes this year. No regrets, some blisters.',
  ] },
  { id: 'visitor', who: 'the visitor', hello: 'Lovely town. I came for one day. That was in spring.', lines: [
    'I have ninety photos of the same roof. My family will be thrilled.',
    'Do you know the way to the station? There is a station, right?',
    'I bought a map. It turned out to be a menu. Best map I ever had.',
  ] },
  { id: 'watch', who: 'the night watch', hello: 'Good evening. Or morning. A leaf moved earlier, and I wrote it down.', lines: [
    'At night I guard the street. By day I guard the tea cart.',
    'If my eyes are closed, I am only listening harder.',
    'Crime this year: one missing sandwich. The cat is a person of interest.',
  ] },
];
export const folkOf = (id: string): Folk | undefined => FOLK.find((f) => f.id === id);

export interface Said { text: string; /** Where the news happened, and what the button there says. */ go?: { focus: Focus; label: string } }

/** What people in town have heard. Only facts from the office, put into their words. */
export function news({ departments, parcels }: Pick<Snapshot, 'departments' | 'parcels'>): Said[] {
  const all = departments.flatMap((department) => department.agents.map((agent) => ({ agent, department })));
  const waiting = all.filter(({ agent }) => agent.state === 'needs_you').toSorted((a, b) => a.agent.lastActiveAt - b.agent.lastActiveAt);
  const fresh = shelves(parcels).fresh.length;
  const busiest = departments.map((d) => ({ d, n: d.agents.filter(isActive).length })).toSorted((a, b) => b.n - a.n)[0];
  const said: Said[] = waiting.slice(0, 2).map(({ agent, department }) => ({
    text: `${agent.name} at ${department.name} is waiting for you. I would go and have a look.`,
    go: { focus: { level: 'person', id: agent.id, departmentId: department.id }, label: `Go to ${agent.name}` },
  }));
  if (fresh) said.push({ text: `${fresh === 1 ? 'One finished job is' : `${fresh} finished jobs are`} on the shelf at Reception. Nobody has looked yet.`, go: { focus: { level: 'place', id: 'deliveries' }, label: 'See the shelf' } });
  if (busiest && busiest.n > 0) said.push({ text: `The lights are on at ${busiest.d.name}. ${busiest.n === 1 ? 'Someone is' : `${busiest.n} are`} working in there.`, go: { focus: { level: 'department', id: busiest.d.id }, label: `Go to ${busiest.d.name}` } });
  return said.length ? said : [{ text: 'No news. Nobody is waiting for you, and no lights are on. Enjoy it.' }];
}

/** First a hello, then news and small talk in turn. Each is said once before anything comes again. */
export function sayAt(folk: Folk, snapshot: Pick<Snapshot, 'departments' | 'parcels'>, turn: number): Said {
  if (turn === 0) return { text: folk.hello };
  const heard = news(snapshot);
  const talk = Array.from({ length: Math.max(heard.length, folk.lines.length) }, (_, i): Said[] => [...(heard[i] ? [heard[i]] : []), ...(folk.lines[i] ? [{ text: folk.lines[i] }] : [])]).flat();
  return talk[(turn - 1) % talk.length]!;
}
