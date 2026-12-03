# LLD: `EventBus` & `TimerManager`

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md)
- **Related ADRs:** [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md)

---

## 1. Purpose
Provides deterministic synchronous pub/sub messaging (`EventBus`) and tick-counted scheduling (`TimerManager`) with automatic owner-scoped cleanup when nodes detach.

## 2. Public API Signatures

```ts
// packages/runtime/src/core/EventBus.ts

export type EventHandler<T = unknown> = (payload: T) => void;
export type Unsubscribe = () => void;

export class EventRecursionError extends Error {
  readonly eventName: string;
  readonly maxDepth: number;
  constructor(eventName: string, maxDepth: number);
}

export class EventBus {
  static readonly MAX_DEPTH = 32;

  /**
   * Registers a listener. Optional `ownerId` tags the subscription for bulk cleanup
   * via `removeByOwner(ownerId)` when a node detaches.
   */
  on<T = unknown>(event: string, handler: EventHandler<T>, ownerId?: string): Unsubscribe;

  /** Registers a one-shot listener that auto-unsubscribes before invoking `handler`. */
  once<T = unknown>(event: string, handler: EventHandler<T>, ownerId?: string): Unsubscribe;

  /** Removes a specific handler for `event`. */
  off<T = unknown>(event: string, handler: EventHandler<T>): void;

  /** Synchronously invokes all active listeners for `event` in registration order. */
  emit<T = unknown>(event: string, payload?: T): void;

  /** Removes every subscription registered under `ownerId`. */
  removeByOwner(ownerId: string): void;

  /** Clears all listeners and resets recursion depth. */
  clear(): void;
}
```

```ts
// packages/runtime/src/core/TimerManager.ts

export type TimerHandle = number; // Monotonic positive integer ID

export class TimerManager {
  /** Schedules `callback` to fire once after `delayTicks` ticks (`>= 1`). */
  afterTicks(delayTicks: number, callback: () => void, ownerId?: string): TimerHandle;

  /** Schedules `callback` to fire every `intervalTicks` ticks (`>= 1`). */
  everyTicks(intervalTicks: number, callback: () => void, ownerId?: string): TimerHandle;

  /** Cancels a scheduled timer by handle (no-op if already fired or cancelled). */
  cancel(handle: TimerHandle): void;

  /** Cancels all timers registered under `ownerId`. */
  cancelByOwner(ownerId: string): void;

  /**
   * Called once per tick during Phase 3 (Timer Dispatch).
   * Fires all timers due at `currentTick` in monotonic handle order.
   */
  tick(currentTick: number): void;

  /** Resets all timers and handle counter. */
  clear(): void;
}
```

## 3. Data Structures & State
- **`EventBus`:**
  - `listeners: Map<string, Array<{ id: number; handler: EventHandler; once: boolean; ownerId?: string; removed: boolean }>>`
  - `depth: number` — active nested `emit()` call count.
  - Iterating during `emit()` snapshots the current array length (or marks `removed = true` and compacts after depth returns to `0`) so adding/removing listeners inside a handler never skips or corrupts iteration.
- **`TimerManager`:**
  - `nextHandle: number = 1`
  - `currentTick: number = 0` (updated at start of `tick(currentTick)`)
  - `timers: Map<TimerHandle, { handle: number; dueTick: number; interval: number | null; callback: () => void; ownerId?: string; cancelled: boolean }>`
  - Because `Map` preserves insertion order and `nextHandle` is strictly monotonic, iterating `timers` naturally visits due timers in deterministic creation order.

## 4. Invariants
1. **Deterministic order:** Event listeners run strictly in registration order; due timers run strictly in monotonic `TimerHandle` order.
2. **Mutation safety during dispatch:**
   - Unsubscribing a listener during `emit()` prevents it from firing if it hasn't run yet in the current dispatch.
   - Subscribing a new listener during `emit()` does **not** fire it for the already-in-flight event.
   - Cancelling a timer inside another timer's callback on the same tick prevents the cancelled timer from firing.
3. **Recursion guard:** Nested `emit()` depth exceeding `EventBus.MAX_DEPTH` (`32`) immediately throws `EventRecursionError` and unwinds `depth` in a `finally` block.
4. **Zero wall-clock time:** `TimerManager` counts integer ticks only; never uses `setTimeout` or milliseconds.
5. **Owner cleanup:** Calling `removeByOwner(nodeId)` and `cancelByOwner(nodeId)` during Phase 7 (Destroy Flush) guarantees destroyed nodes leak zero listeners or timers.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| Nested `emit` depth > 32 | `EventRecursionError` | Includes `eventName` and `maxDepth` |
| `afterTicks(n)` or `everyTicks(n)` with `!Number.isInteger(n) \|\| n < 1` | `RangeError` | `"Tick delay/interval must be an integer >= 1, received <n>"` |
| Empty string event name | `Error` | `"Event name must be a non-empty string"` |

## 6. Example Usage

```ts
const bus = new EventBus();
const timers = new TimerManager();

bus.on("boss:healthZero", () => {
  timers.afterTicks(60, () => bus.emit("level:complete"), "boss_1");
}, "boss_1");
```

## 7. Non-Goals
- Async/Promise-based event dispatch (all gameplay events are synchronous within a tick).
- Wildcard or regex event matching (v1.0 uses exact `namespace:verb` string keys).

## 8. Acceptance Tests (Vitest)
Colocated in `EventBus.test.ts` and `TimerManager.test.ts`:
- [ ] Listeners fire in exact registration order; `once` fires exactly once.
- [ ] Removing a downstream listener mid-`emit` prevents it from running; adding a listener mid-`emit` defers it to the next `emit`.
- [ ] Infinite ping-pong `emit` throws `EventRecursionError` at depth > 32 and leaves `EventBus` usable afterward.
- [ ] `removeByOwner(id)` removes only subscriptions belonging to `id`.
- [ ] `afterTicks(5)` fires on `currentTick + 5` and never again; `everyTicks(3)` fires on `+3, +6, +9`.
- [ ] Multiple timers due on the same tick fire in monotonic `TimerHandle` order.
- [ ] Cancelling timer B from inside timer A's callback on the same tick skips timer B.
- [ ] `cancelByOwner(id)` removes all pending timers for `id`.
- [ ] `delayTicks < 1` or non-integer throws `RangeError`.
