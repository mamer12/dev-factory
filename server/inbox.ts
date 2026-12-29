import { randomUUID } from 'node:crypto';
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';

/** What you say, handed over one message at a time while a conversation stays open. */
export class Inbox implements AsyncIterable<SDKUserMessage> {
  #waiting: ((r: IteratorResult<SDKUserMessage>) => void) | null = null;
  #queue: SDKUserMessage[] = [];
  #closed = false;

  push(text: string): void {
    const message: SDKUserMessage = { type: 'user', uuid: randomUUID(), /* or a stop could not tell that it still waits */ message: { role: 'user', content: text }, parent_tool_use_id: null };
    if (this.#waiting) { this.#waiting({ value: message, done: false }); this.#waiting = null; }
    else this.#queue = [...this.#queue, message];
  }

  close(): void {
    this.#closed = true;
    this.#waiting?.({ value: undefined, done: true });
    this.#waiting = null;
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const [first, ...rest] = this.#queue;
        if (first) { this.#queue = rest; return Promise.resolve({ value: first, done: false }); }
        if (this.#closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => { this.#waiting = resolve; });
      },
    };
  }
}
