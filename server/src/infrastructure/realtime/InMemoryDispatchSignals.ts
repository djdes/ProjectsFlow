import { randomUUID } from 'node:crypto';
import { topics, type DispatchSignals, type DispatchTopic, type DispatchHint } from '../../application/agent/DispatchSignals.js';

type Channel = {
  versions: Record<DispatchTopic, string>;
  waiters: Set<() => void>;
};

// A restart or eviction changes the cursor, triggering a full index check.
// No subscription is created by a writer. Nothing here carries customer content.
export class InMemoryDispatchSignals implements DispatchSignals {
  private readonly channels = new Map<string, Channel>();

  constructor(private readonly waitMs = 20_000, private readonly capacity = 512) {}

  notify(userId: string, topic: DispatchTopic): void {
    const channel = this.channels.get(userId);
    if (!channel) return;
    channel.versions[topic] = randomUUID();
    for (const wake of [...channel.waiters]) wake();
  }

  async wait(userId: string, cursor: string, stop: AbortSignal): Promise<DispatchHint | null> {
    let channel = this.channels.get(userId);
    if (!channel) {
      if (this.channels.size >= this.capacity) {
        const idle = [...this.channels].find(([, v]) => !v.waiters.size);
        if (!idle) return null;
        this.channels.delete(idle[0]);
      }
      channel = {
        versions: { queue: randomUUID(), tasks: randomUUID(), kb: randomUUID() },
        waiters: new Set(),
      };
    }
    this.channels.delete(userId);
    this.channels.set(userId, channel);
    const { versions, waiters } = channel;
    const previous = cursor.split('.');
    const read = () => ({
      cursor: topics.map(topic => versions[topic]).join('.'),
      changed: topics.filter((topic, i) => previous[i] !== versions[topic]),
    });
    const first = read();
    if (first.changed.length || stop.aborted) return first;
    if (waiters.size >= 3) return null;
    return new Promise(resolve => {
      const wake = () => {
        waiters.delete(wake);
        clearTimeout(timer);
        stop.removeEventListener('abort', wake);
        resolve(read());
      };
      const timer = setTimeout(wake, this.waitMs);
      stop.addEventListener('abort', wake, { once: true });
      waiters.add(wake);
    });
  }
}
