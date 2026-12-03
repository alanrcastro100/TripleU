export type EventHandler<T = unknown> = (payload: T) => void;
export type Unsubscribe = () => void;

export class EventRecursionError extends Error {
  readonly eventName: string;
  readonly maxDepth: number;

  constructor(eventName: string, maxDepth: number) {
    super(
      `EventBus recursion depth exceeded (${maxDepth}) while emitting "${eventName}"`,
    );
    this.name = "EventRecursionError";
    this.eventName = eventName;
    this.maxDepth = maxDepth;
  }
}

interface ListenerEntry {
  readonly handler: EventHandler<unknown>;
  readonly once: boolean;
  readonly ownerId: string | undefined;
  removed: boolean;
}

export class EventBus {
  static readonly MAX_DEPTH = 32;

  private readonly listeners = new Map<string, ListenerEntry[]>();
  private depth = 0;

  on<T = unknown>(
    event: string,
    handler: EventHandler<T>,
    ownerId?: string,
  ): Unsubscribe {
    return this.addListener(event, handler as EventHandler<unknown>, false, ownerId);
  }

  once<T = unknown>(
    event: string,
    handler: EventHandler<T>,
    ownerId?: string,
  ): Unsubscribe {
    return this.addListener(event, handler as EventHandler<unknown>, true, ownerId);
  }

  off<T = unknown>(event: string, handler: EventHandler<T>): void {
    const list = this.listeners.get(event);
    if (!list) return;
    for (const entry of list) {
      if (!entry.removed && entry.handler === (handler as EventHandler<unknown>)) {
        entry.removed = true;
      }
    }
    if (this.depth === 0) {
      this.compact(event);
    }
  }

  emit<T = unknown>(event: string, payload?: T): void {
    if (!event) {
      throw new Error("Event name must be a non-empty string");
    }
    if (this.depth >= EventBus.MAX_DEPTH) {
      throw new EventRecursionError(event, EventBus.MAX_DEPTH);
    }

    const list = this.listeners.get(event);
    if (!list || list.length === 0) return;

    // Snapshot length so listeners added mid-emit do not fire for this emit
    const snapshotLen = list.length;
    this.depth += 1;
    try {
      for (let i = 0; i < snapshotLen; i++) {
        const entry = list[i];
        if (!entry || entry.removed) continue;
        if (entry.once) {
          entry.removed = true;
        }
        entry.handler(payload);
      }
    } finally {
      this.depth -= 1;
      if (this.depth === 0) {
        this.compactAll();
      }
    }
  }

  removeByOwner(ownerId: string): void {
    for (const [event, list] of this.listeners) {
      for (const entry of list) {
        if (entry.ownerId === ownerId) {
          entry.removed = true;
        }
      }
      if (this.depth === 0) {
        this.compact(event);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
    this.depth = 0;
  }

  private addListener(
    event: string,
    handler: EventHandler<unknown>,
    once: boolean,
    ownerId?: string,
  ): Unsubscribe {
    if (!event) {
      throw new Error("Event name must be a non-empty string");
    }
    let list = this.listeners.get(event);
    if (!list) {
      list = [];
      this.listeners.set(event, list);
    }
    const entry: ListenerEntry = { handler, once, ownerId, removed: false };
    list.push(entry);

    return () => {
      entry.removed = true;
      if (this.depth === 0) {
        this.compact(event);
      }
    };
  }

  private compact(event: string): void {
    const list = this.listeners.get(event);
    if (!list) return;
    const next = list.filter((e) => !e.removed);
    if (next.length === 0) {
      this.listeners.delete(event);
    } else {
      this.listeners.set(event, next);
    }
  }

  private compactAll(): void {
    for (const event of Array.from(this.listeners.keys())) {
      this.compact(event);
    }
  }
}
