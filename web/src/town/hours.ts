export type Time = 'day' | 'evening' | 'night';
/** 'clock' follows the computer's own time. */
export type TimeChoice = 'clock' | Time;

const DAWN = 6;
const MORNING = 7;
const DUSK = 17;
const DARK = 19;

/** Low, warm light around sunrise and sunset, dark in between. */
export function timeAt(hour: number): Time {
  if (hour >= MORNING && hour < DUSK) return 'day';
  return (hour >= DAWN && hour < MORNING) || (hour >= DUSK && hour < DARK) ? 'evening' : 'night';
}
export const timeNow = (choice: TimeChoice, now = new Date()): Time => (choice === 'clock' ? timeAt(now.getHours()) : choice);
