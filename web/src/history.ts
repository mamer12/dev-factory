import type { Agent, Change, Department, Snapshot } from '../../shared/types.ts';

export type EventKind = 'began' | 'got' | 'gave' | 'back' | 'saved' | 'ended';
export interface Event { at: number; kind: EventKind; text: string; /** Whose job it was, if it was somebody else's part. */ who?: string }

/** A busy day has hundreds of hand-overs. The latest say enough. */
export const MOST_EVENTS = 60;

/**
 * What the records say about one agent, newest first. Nothing is guessed: git changes belong to the project,
 * so they are told as "saved in the project meanwhile" and never as the work of this agent.
 */
export function historyOf(agent: Agent, { name }: Pick<Department, 'name'>, handovers: Snapshot['handovers'], changes: readonly Change[] = []): Event[] {
  const got = handovers.find((h) => h.kind === 'assigned' && h.to.id === agent.id);
  const events: Event[] = [
    got ? { at: got.at, kind: 'got', text: got.task, who: got.from.name } : { at: agent.startedAt, kind: 'began', text: `Began in ${name}` },
    ...handovers.filter((h) => h.kind === 'assigned' && h.from.id === agent.id).map((h): Event => ({ at: h.at, kind: 'gave', text: h.task, who: h.to.name })),
    ...handovers.filter((h) => h.kind === 'reported' && h.to.id === agent.id).map((h): Event => ({ at: h.at, kind: 'back', text: h.task, who: h.from.name })),
    ...changes.map((c): Event => ({ at: c.at, kind: 'saved', text: c.what })),
    ...(agent.state === 'finished' ? [{ at: agent.lastActiveAt, kind: 'ended' as const, text: 'Finished' }] : []),
  ];
  // Written in the order things happen, so at the same moment the later one is on top.
  const sorted = events.toReversed().toSorted((a, b) => b.at - a.at);
  // The beginning always stays, however long the day was.
  return sorted.length > MOST_EVENTS ? [...sorted.slice(0, MOST_EVENTS - 1), sorted.at(-1)!] : sorted;
}

export const KIND_TEXT: Readonly<Record<EventKind, (who: string) => string>> = {
  began: () => '', ended: () => '', saved: () => 'Saved in the project meanwhile',
  got: (who) => `Got this from ${who}`, gave: (who) => `Gave this to ${who}`, back: (who) => `${who} brought this back`,
};

/** Something to say when you do not know how to begin. They only fill the box, sending stays your choice. */
export const openers = (state: Agent['state']): readonly string[] => (
  state === 'working' || state === 'waiting_helper' ? ['What are you busy with?', 'What is the hardest part?', 'What comes next?']
    : state === 'needs_you' ? ['What do you need from me?', 'What are my options?', 'What would you do?']
      : ['What did you get done?', 'What was the hardest part?', 'What would you do next?']
);
