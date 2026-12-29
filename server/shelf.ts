import { z } from 'zod';
import type { Filed } from '../shared/types.ts';
import { SpaceFile } from './keep.ts';
import type { Move } from './moves.ts';

const DAY = 24 * 3_600_000;
/** Older than any session the office still shows. */
const FORGET_AFTER = 120 * DAY;

const Notes = z.strictObject({
  schemaVersion: z.literal(1),
  /** By agent. `at` is when the work that was looked at ended, so newer work arrives as a new parcel. */
  filed: z.record(z.string().max(100), z.strictObject({ at: z.number(), how: z.enum(['kept', 'sent_back']) })),
});

/** Remembers which finished work was already looked at, with ids and times only. */
export class Shelf {
  readonly #file: SpaceFile<z.infer<typeof Notes>>;
  constructor(folder?: string) { this.#file = new SpaceFile('deliveries', Notes, { schemaVersion: 1, filed: {} }, folder); }

  filed(space: string, agentId: string, endedAt: number): Filed {
    const note = this.#file.read(space).filed[agentId];
    return note && note.at >= endedAt ? note.how : null;
  }

  file(space: string, parcels: readonly { agentId: string; at: number }[], how: Filed, now = Date.now()): void {
    const ids = new Set(parcels.map((p) => p.agentId));
    const others = Object.entries(this.#file.read(space).filed).filter(([id, n]) => !ids.has(id) && now - n.at < FORGET_AFTER);
    const fresh = how === null ? [] : parcels.map((p) => [p.agentId, { at: p.at, how }] as const);
    this.#file.write(space, { schemaVersion: 1, filed: Object.fromEntries([...others, ...fresh]) });
  }

  /** Work you looked at stays looked at when its project moves to another space. */
  follow(moves: readonly Move[]): void {
    for (const { from, to, people = [] } of moves) {
      if (from.space === to.space) continue;
      const gone = new Set(people);
      const all = Object.entries(this.#file.read(from.space).filed);
      const going = all.filter(([id]) => gone.has(id));
      if (!going.length) continue;
      this.#file.write(to.space, { schemaVersion: 1, filed: { ...this.#file.read(to.space).filed, ...Object.fromEntries(going) } });
      this.#file.write(from.space, { schemaVersion: 1, filed: Object.fromEntries(all.filter(([id]) => !gone.has(id))) });
    }
  }
}
