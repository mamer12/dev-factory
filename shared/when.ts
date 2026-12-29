/** When something comes round, in the time of this computer. Used by the server to act and by the page to say it in words. */
export type When =
  | { type: 'once'; at: number }
  /** 0 is Sunday. `time` is like "09:00". */
  | { type: 'days'; days: number[]; time: string }
  | { type: 'hours'; every: number };

const HOUR = 3_600_000;
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The first time after `after`, or null when there is none any more. */
export function nextTime(when: When, after: number): number | null {
  if (when.type === 'once') return when.at > after ? when.at : null;
  if (when.type === 'hours') return after + when.every * HOUR;
  const [hour, minute] = when.time.split(':').map(Number) as [number, number];
  const from = new Date(after);
  // One more than a week, for a weekly time that was earlier today. Counted in days, so a clock change keeps the hour.
  for (let i = 0; i <= 7; i++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, hour, minute);
    if (day.getTime() > after && when.days.includes(day.getDay())) return day.getTime();
  }
  return null;
}

/** "Monday to Thursday" reads better than four names. Weeks start on Sunday here. */
function sayDays(days: readonly number[]): string {
  const all = [...new Set(days)].toSorted((a, b) => a - b);
  if (all.length === 7) return 'Every day';
  const isRow = all.length > 2 && all.every((d, i) => d === all[0]! + i);
  if (isRow) return `${NAMES[all[0]!]} to ${NAMES[all.at(-1)!]}`;
  if (all.length === 1) return `Every ${NAMES[all[0]!]}`;
  return `${all.slice(0, -1).map((d) => NAMES[d]).join(', ')} and ${NAMES[all.at(-1)!]}`;
}

export function sayTime(at: number, now = Date.now()): string {
  const [day, today] = [new Date(at), new Date(now)];
  const time = day.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const apart = Math.round((new Date(day).setHours(0, 0, 0, 0) - new Date(today).setHours(0, 0, 0, 0)) / (24 * HOUR));
  if (apart === 0) return `today at ${time}`;
  if (apart === 1) return `tomorrow at ${time}`;
  if (apart === -1) return `yesterday at ${time}`;
  return `${day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} at ${time}`;
}

export function sayWhen(when: When, now = Date.now()): string {
  if (when.type === 'once') { const said = sayTime(when.at, now); return `Once, ${said}`; }
  if (when.type === 'hours') return when.every === 1 ? 'Every hour' : `Every ${when.every} hours`;
  return `${sayDays(when.days)} at ${when.time}`;
}
