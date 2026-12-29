/** One goal for a whole team. The one who leads plans, hands out, has it checked and delivers. The page shows these words before anything starts. */
export interface TeamJob { /** Nobody named means the lead picks who fits. */ members: readonly string[]; stopAtUsd: number }
export const MOST_MEMBERS = 8;
/** Stands for all of them in a list of names. Not a possible name of a helper. */
export const EVERYONE = '*';
export const GOAL_LIMITS = [1, 2, 5, 10, 20] as const;

const FIRST = 'You lead this job. Work like this:';
const LAST = 'and what is left for me.';

const list = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export function leadBrief(members: readonly string[]): string {
  const who = members.length ? `these team members: ${list(members)}` : 'the team members who fit it best';
  return `${FIRST}

1. Plan. Say in a few lines what will be done, who does what, and how we will know that it is good. Keep it as small as the goal allows.
2. Hand out the work with your Agent tool to ${who}. Tell each one the goal, their part, which files are theirs and what to hand back. Two of them never change the same file at the same time.
3. Check. Look at what comes back yourself, then let a team member who did not make it compare it with the goal. Send it back when it is not good, twice at most.
4. Stay inside this project. Do not publish, send, push, buy or delete anything on your own. When you need that, or a decision that is mine, stop and ask me.
5. Deliver. End with what is done and where it is, what was checked and how, what did not work, ${LAST}`;
}
export const goalText = (goal: string, members: readonly string[]): string => `${goal.trim()}\n\n${leadBrief(members)}`;
/** Your own words, without the rules for the lead. They were shown before it started. */
export function withoutBrief(text: string): string {
  const from = text.indexOf(`\n\n${FIRST}\n`);
  const to = from === -1 ? -1 : text.indexOf(LAST, from);
  return to === -1 ? text : `${text.slice(0, from)}\n\nFor the whole team.${text.slice(to + LAST.length)}`;
}
