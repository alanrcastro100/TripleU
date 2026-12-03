# LLD: `TickRateManager` & Deterministic PRNG

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md)

---

## 1. Purpose
`TickRateManager` drives the fixed-step simulation clock using a frame-delta accumulator with catch-up capping, isolating game logic completely from variable render frame rates. This LLD also specifies the companion zero-dependency `mulberry32` PRNG and `hash32` seeding utilities (`prng.ts`) used across the runtime.

## 2. Public API Signatures

```ts
// packages/runtime/src/core/TickRateManager.ts

export interface TickRateConfig {
  /** Fixed ticks per second. Valid range: [15, 240]. Default: 60. */
  tickRate?: number;
  /** Maximum simulation ticks executed per advance() call. Valid range: [1, 60]. Default: 5. */
  maxCatchUpTicks?: number;
}

export interface TickStepInfo {
  readonly tick: number; // 0-based index of the tick being executed
  readonly dt: number;   // Fixed 1 / tickRate in seconds
  readonly time: number; // tick * dt in seconds
}

export type TickCallback = (info: TickStepInfo) => void;

export class TickRateManager {
  readonly tickRate: number;
  readonly dt: number;
  readonly maxCatchUpTicks: number;

  constructor(config?: TickRateConfig);

  /** Current completed tick count (next tick to run is `currentTick`). */
  get currentTick(): number;

  /** Elapsed simulation time in seconds (`currentTick * dt`). */
  get simTime(): number;

  /** Interpolation factor in [0, 1) for external renderers only. */
  get alpha(): number;

  /** Whether simulation stepping is paused (advance() becomes a no-op). */
  get paused(): boolean;
  set paused(value: boolean);

  /**
   * Feeds a host frame delta (in seconds) into the accumulator and invokes
   * `onTick` for each fixed step earned, up to `maxCatchUpTicks`.
   * Returns the number of ticks executed.
   */
  advance(frameDeltaSec: number, onTick: TickCallback): number;

  /**
   * Headless / debug helper: executes exactly `count` fixed ticks immediately,
   * bypassing the accumulator (does not modify `accumulator`).
   */
  stepTicks(count: number, onTick: TickCallback): void;

  /** Resets tick counter and accumulator to 0 (used on scene/replay restart). */
  reset(): void;
}
```

```ts
// packages/runtime/src/core/prng.ts

/** Deterministic 32-bit FNV-1a hash combining a numeric seed and a string key. */
export function hash32(seed: number, key: string): number;

/**
 * Pure 32-bit Mulberry32 PRNG returning floats in [0, 1).
 * Identical across all ES2022 JS engines.
 */
export function createPrng(seed: number): () => number;
```

## 3. Data Structures & State
- `accumulator: number` — accumulated unconsumed frame time in seconds (`>= 0`, `< dt` after `advance()`).
- `_currentTick: number` — monotonically increasing integer starting at `0`.
- `_paused: boolean` — defaults to `false`.
- `createPrng` closes over a single 32-bit unsigned integer `state = seed >>> 0`.

## 4. Invariants
1. `dt` is strictly immutable after construction (`1 / tickRate`).
2. `advance(frameDeltaSec, onTick)` never passes `frameDeltaSec` or `alpha` to `onTick`.
3. If `accumulator >= dt * maxCatchUpTicks`, `advance()` runs exactly `maxCatchUpTicks` ticks and **discards** excess remainder (`accumulator = 0`) so a lag spike cannot queue infinite catch-up debt.
4. `alpha` is always strictly in `[0, 1)` after `advance()`.
5. `TickRateManager` never calls `Date.now()`, `performance.now()`, `requestAnimationFrame`, or `setTimeout`; the host passes `frameDeltaSec` explicitly.
6. `createPrng(s)` produces an identical sequence for any identical 32-bit integer `s` across runs.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `tickRate < 15 \|\| tickRate > 240 \|\| !Number.isFinite(tickRate)` | `RangeError` | `"tickRate must be a finite number in [15, 240], received <val>"` |
| `maxCatchUpTicks < 1 \|\| maxCatchUpTicks > 60 \|\| !Number.isInteger(maxCatchUpTicks)` | `RangeError` | `"maxCatchUpTicks must be an integer in [1, 60], received <val>"` |
| `frameDeltaSec < 0 \|\| !Number.isFinite(frameDeltaSec)` | `RangeError` | `"frameDeltaSec must be a finite non-negative number, received <val>"` |
| `stepTicks(count)` with `!Number.isInteger(count) \|\| count < 0` | `RangeError` | `"count must be a non-negative integer, received <val>"` |

## 6. Example Usage

```ts
const clock = new TickRateManager({ tickRate: 60, maxCatchUpTicks: 5 });

// Simulated 144 FPS host loop
clock.advance(1 / 144, ({ tick, dt, time }) => {
  world.runTick(tick, dt, time);
});

// Headless deterministic test
clock.stepTicks(120, ({ tick, dt, time }) => {
  world.runTick(tick, dt, time);
});
```

## 7. Non-Goals
- Owning a `requestAnimationFrame` or Node `setInterval` loop (owned by the host/browser runner).
- Time-dilation / slow-motion scaling (can be layered externally if ever needed post-v1.0).
- Cross-platform bit-identical floating-point math beyond 32-bit integer PRNG.

## 8. Acceptance Tests (Vitest)
Colocated in `TickRateManager.test.ts` and `prng.test.ts`:
- [ ] Executes exact fixed `dt = 1 / tickRate` steps for arbitrary `frameDeltaSec` inputs.
- [ ] Running 1.0s of simulated time at 30 FPS (`30 × 1/30`), 60 FPS (`60 × 1/60`), and 144 FPS (`144 × 1/144`) executes the exact same 60 ticks with identical `TickStepInfo`.
- [ ] Large spike (`frameDeltaSec = 2.0` at `60 Hz`, `maxCatchUpTicks = 5`) runs at most 5 ticks and resets excess accumulator (`alpha === 0`).
- [ ] `paused = true` causes `advance()` to return `0` without mutating `accumulator` or `currentTick`.
- [ ] `stepTicks(n)` runs `n` ticks deterministically and increments `currentTick` by `n`.
- [ ] Invalid `tickRate`, `maxCatchUpTicks`, negative/`NaN` `frameDeltaSec`, and invalid `stepTicks` throw `RangeError`.
- [ ] `createPrng(hash32(seed, nodeId))` produces identical sequences across runs and stays strictly in `[0, 1)`.
