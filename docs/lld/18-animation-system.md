# LLD: `AnimationSystem` (Spritesheet Clips & Transform Tweens)

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md)
- **Extends:** [`03-scene-graph.md`](03-scene-graph.md), [`06-render-snapshot.md`](06-render-snapshot.md), [`07-serialization-and-engine.md`](07-serialization-and-engine.md)

---

## 1. Purpose
Implements deterministic, runtime-driven spritesheet animations and transform tweens inside `@tripleu/runtime` during **Phase 6 (Animation Step)** of the 8-phase fixed-step tick loop. Emits exact `anim:frame`, `anim:finished`, and `tween:finished` events over `EventBus` and populates `SpriteRenderItem.anim.frameRect` in `RenderSnapshot` — completely independent of render FPS and with zero DOM/Pixi dependencies.

## 2. Public API Signatures

```ts
// packages/runtime/src/animation/types.ts

export type AnimPlaybackMode = "loop" | "reset" | "stopAtLast" | "reverse";

export interface SpritesheetConfig {
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly margin?: number;   // Outer border margin in px (default: 0)
  readonly spacing?: number;  // Gap between cells in px (default: 0)
  readonly columns?: number;  // Optional columns per row for flat frame indices
}

export interface SpriteAnimClip {
  readonly name: string;
  /** Ordered frame column indices (0-based). Must be non-empty. */
  readonly frames: readonly number[];
  /** Optional 0-based spritesheet row index (default: 0). */
  readonly row?: number;
  /** Playback rate in frames per second (> 0). */
  readonly fps: number;
  readonly mode: AnimPlaybackMode;
}

export interface FrameRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface AnimFrameEventPayload {
  readonly entityId: string;
  readonly clip: string;
  /** Sequence index within `clip.frames` (0..frames.length-1). */
  readonly frameIndex: number;
  /** Actual spritesheet frame number (`clip.frames[frameIndex]`). */
  readonly frame: number;
  readonly tick: number;
}

export interface AnimFinishedEventPayload {
  readonly entityId: string;
  readonly clip: string;
  readonly tick: number;
}

export type TweenProperty =
  | "x"
  | "y"
  | "rotation"
  | "scaleX"
  | "scaleY"
  | "skewX"
  | "skewY"
  | "pivotX"
  | "pivotY"
  | "anchorX"
  | "anchorY"
  | "alpha"
  | "tilePositionX"
  | "tilePositionY";

export type EasingName =
  | "linear"
  | "easeIn"
  | "easeOut"
  | "easeInOut"
  | "quartIn"
  | "quartOut"
  | "bounce";

export type TweenLoopMode = "once" | "loop" | "pingPong";

export interface TweenConfig {
  readonly id: string;
  readonly property: TweenProperty;
  /** Optional explicit start value; defaults to the node's current property value on start. */
  readonly from?: number;
  readonly to: number;
  /** Duration in seconds (> 0). Ignored if `durationTicks` is provided. */
  readonly durationSec?: number;
  /** Exact duration in fixed ticks (integer >= 1). Takes precedence over `durationSec`. */
  readonly durationTicks?: number;
  /** Optional initial delay in seconds (>= 0, default: 0) before interpolation starts. */
  readonly delaySec?: number;
  readonly easing?: EasingName;   // Default: "linear"
  readonly loop?: TweenLoopMode;  // Default: "once"
  readonly autoplay?: boolean;    // Default: true
}

export interface TweenFinishedEventPayload {
  readonly entityId: string;
  readonly tweenId: string;
  readonly property: TweenProperty;
  readonly tick: number;
}
```

```ts
// packages/runtime/src/animation/AnimationSystem.ts

import type { EventBus } from "../core/EventBus.js";
import type { Scene } from "../scene/Scene.js";
import type { EasingName, FrameRect, SpritesheetConfig } from "./types.js";

/** Pure deterministic frame rectangle calculation from spritesheet config + frame/row. */
export function computeFrameRect(
  sheet: SpritesheetConfig,
  frame: number,
  row?: number,
): FrameRect;

/** Pure easing function mapping normalized progress t in [0, 1] -> eased value in [0, 1]. */
export function evaluateEasing(easing: EasingName, t: number): number;

export class AnimationSystem {
  constructor(eventBus: EventBus);

  /**
   * Executes Phase 6 of the fixed-step tick loop:
   * traverses active (`enabled && !pendingDestroy`) nodes in pre-order DFS,
   * advancing spritesheet animations and transform tweens by fixed `dt`.
   */
  step(scene: Scene, dt: number, tick: number): void;
}
```

```ts
// packages/runtime/src/scene/EntitySprite.ts (v0.5 additions)

export interface SpriteAnimPlaybackState {
  readonly clipName: string;
  frameIndex: number;
  accumulatorSec: number;
  playing: boolean;
  paused: boolean;
}

export class EntitySprite extends Entity {
  spritesheet: SpritesheetConfig | null;
  readonly clips: Map<string, SpriteAnimClip>;
  defaultClip: string | null;
  animState: SpriteAnimPlaybackState | null;

  defineClip(clip: SpriteAnimClip): void;
  playAnim(clipName: string, options?: { readonly restart?: boolean }): void;
  stopAnim(): void;
  pauseAnim(): void;
  resumeAnim(): void;
  /** Computes frozen RenderAnimState for SnapshotBuilder, or null if no clip/sheet active. */
  getRenderAnimState(): RenderAnimState | null;
}
```

```ts
// packages/runtime/src/scene/Entity.ts (v0.5 additions)

export interface ActiveTween {
  readonly id: string;
  readonly property: TweenProperty;
  from: number;
  readonly to: number;
  readonly durationSec: number;
  readonly durationTicks: number | null;
  readonly delaySec: number;
  readonly easing: EasingName;
  readonly loop: TweenLoopMode;
  elapsedDelaySec: number;
  elapsedSec: number;
  elapsedTicks: number;
  direction: 1 | -1;
  playing: boolean;
  initializedFrom: boolean;
}

export class Entity extends Node {
  readonly tweens: ActiveTween[];
  addTween(config: TweenConfig): ActiveTween;
  stopTween(id: string): boolean;
  clearTweens(): void;
}
```

## 3. Data Structures & State
- **Spritesheet Frame Rect Calculation (`computeFrameRect`):**
  - `margin = sheet.margin ?? 0`, `spacing = sheet.spacing ?? 0`.
  - If `row !== undefined`: `col = frame`, `r = row`.
  - Else if `sheet.columns !== undefined && sheet.columns > 0`: `col = frame % sheet.columns`, `r = Math.floor(frame / sheet.columns)`.
  - Else: `col = frame`, `r = 0`.
  - Returns `{ x: margin + col * (sheet.cellWidth + spacing), y: margin + r * (sheet.cellHeight + spacing), w: sheet.cellWidth, h: sheet.cellHeight }`.
- **Spritesheet Playback State Machine (Phase 6):**
  - On `playAnim(clipName, { restart })`:
    - Looks up `clip` in `entity.clips` (throws `RangeError` if unknown).
    - If `animState?.clipName === clipName && !restart && animState.playing`, no-op.
    - Initial `frameIndex` is `clip.mode === "reverse" ? clip.frames.length - 1 : 0`, `accumulatorSec = 0`, `playing = true`, `paused = false`.
  - On `AnimationSystem.step(scene, dt, tick)`:
    - For each active `EntitySprite` with `spritesheet !== null && animState?.playing && !animState.paused`:
      - `frameDuration = 1 / clip.fps`.
      - Add `dt` to `animState.accumulatorSec`.
      - While `animState.accumulatorSec + 1e-9 >= frameDuration && animState.playing`:
        - `animState.accumulatorSec -= frameDuration` (clamp `< 0` to `0`).
        - Advance `frameIndex` according to `clip.mode`:
          - `"loop"`: `frameIndex = (frameIndex + 1) % len`; emit `anim:frame`.
          - `"stopAtLast"`: if `frameIndex + 1 < len`, increment and emit `anim:frame`; else set `playing = false`, emit `anim:finished`, break.
          - `"reset"`: if `frameIndex + 1 < len`, increment and emit `anim:frame`; else set `frameIndex = 0`, `playing = false`, emit `anim:frame` (for reset to 0 if changed), emit `anim:finished`, break.
          - `"reverse"`: if `frameIndex - 1 >= 0`, decrement and emit `anim:frame`; else set `playing = false`, emit `anim:finished`, break.
- **Transform Tweens (Phase 6):**
  - For each active `Entity` with `tweens.length > 0`:
    - For each `tween` where `tween.playing === true`:
      - On first step, if `!tween.initializedFrom`, capture `tween.from` from the node's current property value and set `tween.initializedFrom = true`.
      - Advance either `elapsedTicks += 1` (if `durationTicks !== null`) or `elapsedSec += dt`.
      - Compute normalized `rawT = durationTicks !== null ? elapsedTicks / durationTicks : elapsedSec / durationSec`.
      - Handle completion (`rawT >= 1`):
        - `"once"`: clamp `t = 1`, apply value `to`, set `playing = false`, emit `tween:finished`.
        - `"loop"`: wrap progress modulo duration (`rawT = rawT % 1`) and apply `from + (to - from) * evaluateEasing(easing, rawT)`.
        - `"pingPong"`: flip `direction = -direction`, wrap remainder, and evaluate `effectiveT = direction === 1 ? wrappedT : 1 - wrappedT`.
      - Apply computed numeric value to the target property (`transform.x/y/rotation/scaleX/scaleY/skewX/skewY/pivotX/pivotY/anchorX/anchorY`, `alpha` clamped to `[0, 1]`, or `tilePositionX/Y` on `EntityTilingSprite`).
- **Serialization & Contract Updates:**
  - `SerializedNode` gains optional `spritesheet?: SpritesheetConfig`, `clips?: readonly SpriteAnimClip[]`, `defaultClip?: string`, and `tweens?: readonly TweenConfig[]`.
  - `docs/01-contracts.md` is updated in the same commit per Core Invariant #5.
  - `buildSceneFromDocument` hydrates `spritesheet`, `clips`, `defaultClip` (auto-starting `playAnim(defaultClip)` when set), and `tweens`.
  - `SnapshotBuilder.build()` includes `anim: node.getRenderAnimState()` on `SpriteRenderItem` whenever non-null.

## 4. Invariants
1. **Zero external dependencies:** Pure TypeScript in `@tripleu/runtime`; zero DOM/Pixi/wall-clock calls.
2. **FPS independence:** Advancing `Engine` at simulated 30, 60, and 144 render FPS produces identical `anim:frame` / `anim:finished` tick indices and byte-identical `RenderSnapshot` streams.
3. **Deterministic traversal order:** `AnimationSystem.step()` visits nodes in strict pre-order DFS (`enabled && !pendingDestroy`), matching Phase 4 (`onTick`).
4. **Phase 6 ordering:** Animations advance *after* Phase 4 (`onTick`) and Phase 5 (`Physics`), and *before* Phase 7 (`Destroy Flush`) and Phase 8 (`RenderSnapshot`), so newly updated transforms and frames appear in the same tick's `RenderSnapshot`.
5. **Validated inputs:** `cellWidth > 0`, `cellHeight > 0`, `fps > 0`, `frames.length >= 1`, `durationSec > 0` / `durationTicks >= 1` are enforced with `RangeError` / `SchemaValidationError`.
6. **Alpha safety:** Tweening `alpha` clamps the applied value to `[0, 1]` so `EntitySprite.alpha` never throws mid-tween.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `computeFrameRect` with `cellWidth <= 0`, `cellHeight <= 0`, or negative `frame`/`row` | `RangeError` | Includes invalid parameter name and value |
| `defineClip` with empty `frames` or `fps <= 0` | `RangeError` | Includes clip name and invalid field |
| `playAnim(unknownClip)` | `RangeError` | Includes unknown clip name and entity ID |
| `addTween` with `durationSec <= 0` or `durationTicks < 1` | `RangeError` | Includes tween ID and invalid duration |
| Malformed `spritesheet`, `clips`, or `tweens` in `.u3scene.json` | `SchemaValidationError` | Exact JSON path |

## 6. Example Usage

```ts
sprite.spritesheet = { cellWidth: 32, cellHeight: 32 };
sprite.defineClip({ name: "walk", frames: [0, 1, 2, 3], row: 0, fps: 10, mode: "loop" });
sprite.playAnim("walk");

sprite.addTween({
  id: "bob",
  property: "y",
  to: 120,
  durationTicks: 30,
  easing: "easeInOut",
  loop: "pingPong",
});

engine.events.on("anim:frame", (ev) => { /* deterministic frame callback */ });
engine.events.on("anim:finished", (ev) => { /* exact tick completion */ });
```

## 7. Non-Goals
- Skeletal / bone rigging or Spine/DragonBones import (out of scope for v1.0).
- Non-linear Bezier keyframe curves (v1.0 uses `linear`, `easeIn`, `easeOut`, `easeInOut`).
- Object Editor visual authoring UI (covered in [`19-editor-object-editor.md`](19-editor-object-editor.md)).

## 8. Acceptance Tests (Vitest)
Colocated in `packages/runtime/src/animation/AnimationSystem.test.ts`:
- [ ] `computeFrameRect` accurately calculates `{ x, y, w, h }` with `margin`, `spacing`, explicit `row`, and `columns` wrap-around.
- [ ] `evaluateEasing` satisfies boundary values (`0 -> 0`, `1 -> 1`) and monotonicity for `linear`, `easeIn`, `easeOut`, `easeInOut`.
- [ ] Spritesheet playback modes (`loop`, `reset`, `stopAtLast`, `reverse`) emit `anim:frame` and `anim:finished` on exact expected tick indices.
- [ ] **v0.5 Exit Criterion 1 (FPS independence):** Driving `Engine.advance()` at 30, 60, and 144 simulated render FPS produces identical `anim:frame` / `anim:finished` tick numbers and byte-identical `RenderSnapshot` streams.
- [ ] Transform tweens animate `x`, `y`, `rotation`, `scaleX/Y`, `skewX/Y`, `pivotX/Y`, `anchorX/Y`, `alpha`, and `tilePositionX/Y` across `once`, `loop`, and `pingPong` modes, emitting `tween:finished` at exact tick completion.
- [ ] `parseSceneDocument` + `buildSceneFromDocument` validates and hydrates `spritesheet`, `clips`, `defaultClip`, `nineSlice`, and `tweens`, and `SnapshotBuilder` emits `SpriteRenderItem.anim.frameRect` and `nineSlice`.
- [ ] Invalid `cellWidth`, `fps`, empty `frames`, unknown clip name, or non-positive tween duration throw `RangeError` / `SchemaValidationError`.
