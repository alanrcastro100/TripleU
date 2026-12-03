export type TimerHandle = number;

interface TimerEntry {
  readonly handle: TimerHandle;
  dueTick: number;
  readonly interval: number | null;
  readonly callback: () => void;
  readonly ownerId: string | undefined;
  cancelled: boolean;
}

export class TimerManager {
  private nextHandle = 1;
  private currentTick = 0;
  private readonly timers = new Map<TimerHandle, TimerEntry>();

  afterTicks(delayTicks: number, callback: () => void, ownerId?: string): TimerHandle {
    this.validateTickCount(delayTicks);
    return this.schedule(delayTicks, null, callback, ownerId);
  }

  everyTicks(intervalTicks: number, callback: () => void, ownerId?: string): TimerHandle {
    this.validateTickCount(intervalTicks);
    return this.schedule(intervalTicks, intervalTicks, callback, ownerId);
  }

  cancel(handle: TimerHandle): void {
    const entry = this.timers.get(handle);
    if (entry) {
      entry.cancelled = true;
      this.timers.delete(handle);
    }
  }

  cancelByOwner(ownerId: string): void {
    for (const [handle, entry] of this.timers) {
      if (entry.ownerId === ownerId) {
        entry.cancelled = true;
        this.timers.delete(handle);
      }
    }
  }

  tick(currentTick: number): void {
    this.currentTick = currentTick;
    // Snapshot handles so newly created timers during callbacks never fire on the same tick
    const snapshot = Array.from(this.timers.values());

    for (const entry of snapshot) {
      if (entry.cancelled || entry.dueTick > currentTick) continue;

      if (entry.interval === null) {
        entry.cancelled = true;
        this.timers.delete(entry.handle);
      } else {
        entry.dueTick = currentTick + entry.interval;
      }

      entry.callback();
    }
  }

  clear(): void {
    this.timers.clear();
    this.nextHandle = 1;
    this.currentTick = 0;
  }

  private schedule(
    delayTicks: number,
    interval: number | null,
    callback: () => void,
    ownerId?: string,
  ): TimerHandle {
    const handle = this.nextHandle++;
    this.timers.set(handle, {
      handle,
      dueTick: this.currentTick + delayTicks,
      interval,
      callback,
      ownerId,
      cancelled: false,
    });
    return handle;
  }

  private validateTickCount(n: number): void {
    if (!Number.isInteger(n) || n < 1) {
      throw new RangeError(
        `Tick delay/interval must be an integer >= 1, received ${String(n)}`,
      );
    }
  }
}
