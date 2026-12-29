import { isActive } from './active.ts';
import type { Snapshot } from '../../shared/types.ts';
import { shelves } from './parcels.ts';

const partOfDay = (hour: number): string => (hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening');

/** What the receptionist says. Put together from counts and names, so it costs nothing and is never a guess. */
export function greeting(snapshot: Snapshot, callMe: string, hour = new Date().getHours()): string {
  const agents = snapshot.departments.flatMap((d) => d.agents);
  const need = agents.filter((a) => a.state === 'needs_you');
  const busy = agents.filter((a) => a.rank !== 'helper' && isActive(a)).length;
  const done = shelves(snapshot.parcels).fresh.length;
  const hello = `${partOfDay(hour)}${callMe ? `, ${callMe}` : ''}.`;
  const first = need.length === 1 ? `${need[0]!.name} needs you.` : need.length > 1 ? `${need.length} people need you.` : 'Nobody needs you right now.';
  const second = done ? `${done} finished ${done === 1 ? 'job is' : 'jobs are'} on the shelf.` : busy ? `${busy === 1 ? 'One person is' : `${busy} people are`} working.` : 'It is quiet in here.';
  return `${hello} ${first} ${second}`;
}
