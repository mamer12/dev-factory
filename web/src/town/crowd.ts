import * as T from 'three';
import type { Agent } from '../../../shared/types.ts';
import { Bot } from './bot.ts';
import { bodyFor, loadBody } from './cast.ts';
import type { Figure } from './figure.ts';
import { ringFor } from './glow.ts';
import { look } from './looks.ts';
import { Person } from './person.ts';
import { type Seat, spotOf } from './seating.ts';
import { Toy } from './toy.ts';

/** The people on the one floor that is open. */
export class Crowd {
  readonly people = new Map<string, Figure>();
  /** A ring on the floor for everyone who is busy or needs you. */
  readonly #rings = new Map<string, { state: string; ring: T.Mesh | null }>();
  readonly #coming = new Set<string>();
  readonly #bodies = new Map<string, string>();
  #here = new Map<string, { agent: Agent; seat: Seat }>();
  #gone = false;

  constructor(readonly group: T.Group, readonly onArrive: () => void) {}

  sync(agents: readonly Agent[], seats: ReadonlyMap<string, Seat>, part: number, still: boolean): void {
    this.#here = new Map(agents.flatMap((agent) => { const seat = seats.get(agent.id); return seat?.floor === part ? [[agent.id, { agent, seat }] as const] : []; }));
    for (const [id, person] of this.people) {
      const now = this.#here.get(id);
      // A tie or a badge comes with the job, so a new job means a new body. Realistic people keep theirs.
      const newJob = now && now.agent.level !== person.agent.level && !(person instanceof Person && now.agent.level !== 'bot');
      if (!now || newJob) this.#leave(id, person);
    }
    for (const [id, { agent, seat }] of this.#here) {
      const person = this.people.get(id);
      if (person) person.meet(agent, spotOf(seat, agent.state), still);
      else if (agent.level === 'bot') this.#seat(id, new Bot(agent, spotOf(seat, agent.state)));
      else if (look().people === 'toy') this.#seat(id, new Toy(agent, spotOf(seat, agent.state)));
      else if (!this.#coming.has(id)) void this.#welcome(id, agent);
    }
    this.#circle();
  }

  #circle(): void {
    for (const [id, { ring }] of this.#rings) if (!this.people.has(id)) { ring?.removeFromParent(); ring?.geometry.dispose(); this.#rings.delete(id); }
    for (const [id, { agent }] of this.people) {
      const old = this.#rings.get(id);
      if (old?.state === agent.state) continue;
      old?.ring?.removeFromParent();
      old?.ring?.geometry.dispose();
      const ring = ringFor(agent.state);
      if (ring) this.group.add(ring);
      this.#rings.set(id, { state: agent.state, ring });
    }
  }

  #leave(id: string, person: Figure): void {
    person.dispose();
    this.people.delete(id);
    this.#bodies.delete(id);
    for (const other of this.people.values()) other.forget(person);
  }

  #seat(id: string, figure: Figure): void {
    this.people.set(id, figure);
    this.group.add(figure.root);
    this.#circle();
    this.onArrive();
  }

  /** Good news. Whoever stands around with free hands waves. */
  cheer(): void { for (const person of this.people.values()) person.cheer(); }

  /** Shows a hand-over again: one walks over with a folder, or to the lift when the other is on another floor. False when it cannot start yet. */
  replay(from: string, to: string, kind: 'assigned' | 'reported'): boolean {
    const giver = this.people.get(from);
    if (!giver || (this.#here.has(to) && !this.people.has(to))) return false; // still loading
    return giver.deliver(this.people.get(to) ?? null, kind);
  }

  async #welcome(id: string, agent: Agent): Promise<void> {
    this.#coming.add(id);
    const body = bodyFor(agent, new Set(this.#bodies.values()));
    this.#bodies.set(id, body);
    try {
      const source = await loadBody(body);
      const now = this.#here.get(id);
      if (this.#gone || !now) return;
      this.#seat(id, new Person(now.agent, source, spotOf(now.seat, now.agent.state)));
    } catch (error) {
      console.error('[people]', error);
      this.#bodies.delete(id);
    } finally {
      this.#coming.delete(id);
    }
  }

  update(dt: number, eye: T.Vector3 | null): void {
    for (const person of this.people.values()) {
      const helper = person.agent.state === 'waiting_helper' ? [...this.people.values()].find((p) => p.agent.assignedBy === person.agent.id && p.agent.state === 'working') : undefined;
      person.update(dt, eye, helper ? helper.top(new T.Vector3()) : null);
      const { x, z } = person.root.position;
      this.#rings.get(person.agent.id)?.ring?.position.set(x, 0.05, z);
    }
  }

  dispose(): void {
    this.#gone = true;
    for (const person of this.people.values()) person.dispose();
    this.people.clear();
    this.#circle();
  }
}
