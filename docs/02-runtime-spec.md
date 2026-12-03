# TripleU — Engine Runtime Specification (`@tripleu/runtime`)

> **Status:** Canonical v1.0 Runtime Specification.
> **Scope:** Headless, zero-dependency TypeScript simulation library. Every requirement below must be verifiable in Node via Vitest without DOM, Pixi, or Web Audio.

---

## 1. Fixed-Step Tick Loop (`TickRateManager`)

### Functional Requirements
- Advances simulation in fixed steps `dt = 1 / tickRate` (`tickRate` ∈ `[15, 240]`, default `60`).
- Uses a frame-delta accumulator; clamps accumulated catch-up ticks per host frame to `maxCatchUpTicks` (default `5`) to prevent spiral-of-death stalls.
- Exposes interpolation factor `alpha = accumulator / dt` ∈ `[0, 1)` exclusively for external renderers — logic never reads `alpha` or wall-clock time.
- Supports **headless manual stepping** (`stepTicks(n)`) and **replay playback** (`runReplay(seed, inputFrames)`).

### Exact Intra-Tick Phase Order
Every fixed tick executes these 8 phases in strict deterministic order:

1. **Input Latch:** Capture pending raw input events into an immutable `InputFrame` for `tick`.
2. **Spawn Flush:** Attach queued spawns/instances to the scene graph and invoke `onAttach(ctx)` → `onReady(ctx)` in deterministic creation order.
3. **Timer Dispatch:** Fire `ctx.timers` callbacks due at `tick` in monotonic timer-ID order.
4. **Node Tick (`onTick`):** Traverse active (`enabled === true` and not pending destroy) nodes in **pre-order depth-first** order (parent before children; children in insertion order; attached scripts in attachment order), invoking `script.onTick(dt, ctx)`.
5. **Physics Step:** Sync dirty entity transforms to `PhysicsAdapter`, call `step(dt)`, sync dynamic body transforms back, and emit `physics:enter` / `physics:stay` / `physics:exit` events.
6. **Animation Step:** Advance all active spritesheet clips and transform tweens by `dt`; emit `anim:frame` and `anim:finished` events.
7. **Destroy Flush:** For nodes marked pending destroy, run `onDetach(ctx)` (children before parent), auto-unsubscribe owned events/timers, unregister from `PhysicsAdapter`, and remove from the scene graph.
8. **Snapshot Emission:** Compose world transforms for visible `EntitySprite` nodes, resolve active `Camera`, sort deterministically (`space`: `"world"` before `"screen"`, then `zIndex` asc, then traversal order), freeze, and emit `RenderSnapshot`.

### Acceptance Criteria
- Running an identical scene with identical `(seed, InputFrame[])` at simulated 30, 60, and 144 render FPS produces byte-identical `RenderSnapshot` streams.
- A host frame delta of `1.0s` at `60 Hz` with `maxCatchUpTicks = 5` executes at most `5` simulation ticks and discards excess accumulator time.

---

## 2. Determinism & Identity Invariants

- **Scope:** Same-build fixed-step replay determinism. Cross-platform bit-identical float math and rollback/lockstep netcode are explicitly out of scope for v1.0.
- **Deterministic Node IDs:** Static nodes retain their `.u3scene.json` ID (prefixed `${instanceId}/${childId}` when instanced). Dynamically spawned nodes receive sequential IDs from a per-world counter (`"dyn_1"`, `"dyn_2"`, …). `crypto.randomUUID()` is never used for runtime entity IDs.
- **Per-Node PRNG (`ctx.rng`):** Pure 32-bit JS `mulberry32` generator seeded once at node creation from `hash32(projectSeed, node.id)`. Repeated calls within the same tick advance the stream deterministically.
- **Forbidden Runtime Calls:** ESLint forbids `Math.random`, `Date.now`, `performance.now`, `window`, `document`, and `setTimeout` inside `packages/runtime` and user scripts.

---

## 3. Scene Graph & Coordinate System

### Coordinate System
- 2D screen-aligned Cartesian: `+X` right, `+Y` down; logical pixels as units.
- `rotation`, `skewX`, `skewY`: radians (clockwise positive for rotation).
- `anchorX` / `anchorY`: normalized `0..1` relative to local visual bounds (default `0.5, 0.5`).
- `pivotX` / `pivotY`: local pixel offset around which rotation/scale/skew occur (default `0, 0`).
- **Local vs. World Transforms:** `entity.transform` stores **local** transform relative to its parent `Entity`. `entity.getWorldMatrix()` / `entity.getWorldTransform()` computes the composed 2D affine world transform (cached per tick, invalidated on mutation).

### Node Hierarchy
- `Node` — Base node (`id`, `name`, `parent`, `children`, `enabled`, `scripts[]`). Methods: `addChild`, `removeChild`, `addScript`, `removeScript`, `findById`, `findByName`.
- `Scene extends Node` — World root; owns `RenderSnapshot` assembly and active `Camera` lookup.
- `Entity extends Node` — Adds `transform`, `zIndex`, `visible`, `space: "world" | "screen"` (inherited from parent unless overridden), optional `collider` / `body`.
- `EntitySprite extends Entity` — Adds `assetId`, `tint` (`0xRRGGBB`), `alpha` (`0..1`), optional `nineSlice`, spritesheet animation controller, and transform tween controller.
- `EntityTilingSprite extends Entity` — Repeating tiled texture (`assetId`, `width`, `height`, `tilePositionX/Y`, `tileScaleX/Y`, `tileRotation`, `tint`, `alpha`) for scrolling/parallax backgrounds and patterns.
- `EntityText extends Entity` — Standard (`PIXI.Text`) and Bitmap (`PIXI.BitmapText`) text rendering (`text`, `mode: "standard" | "bitmap"`, optional `fontAssetId`, `style`, `tint`, `alpha`).
- `Camera extends Entity` — Adds `zoom` (default `1`), `active: boolean`. If no active `Camera` exists, defaults to `{ x: viewport.width / 2, y: viewport.height / 2, zoom: 1, rotation: 0 }`.
- `CoreSys extends Node` — Logic-only service node (no transform, not rendered).
  - `CoreSysGrid extends CoreSys` — `offset`, `cellWidth`, `cellHeight`, `cols`, `rows`; `cellToWorld`, `worldToCell`, `neighbors(cell, includeDiagonal?)`, `inBounds(cell)`.
  - `CoreSysGridSeq extends CoreSysGrid` — Adds `orientation: "horizontal" | "vertical"`, `indexToCell(i)`, `cellToIndex(cell)`.
- `Sound extends Node` — Base audio node (`busId`, `volume`).
  - `SoundBasic extends Sound` — Single-clip one-shot or looping playback.
  - `SoundComplex extends Sound` — Declarative state machine over multiple clips (`states`, auto-transitions on `clipEnded`, `transition(stateName, opts)`).

---

## 4. Event Bus & Timers

- **`EventBus`:** Synchronous `emit(event, payload)` executing listeners in registration order, guarded by `MAX_EVENT_DEPTH = 32` (throws `EventRecursionError` on overflow).
- **Scoped Cleanup:** Subscriptions created via `ctx.events.on` / `once` and timers created via `ctx.timers.afterTicks` / `everyTicks` are tagged with the owning `node.id` and automatically purged on `onDetach`.
- **Structural Safety:** `ctx.scenes.destroy(node)` marks `node` pending destroy immediately (preventing further `onTick` / event delivery) and removes it during Phase 7.

---

## 5. Input System (`InputManager`)

- Buffers raw host events (keyboard, mouse, multi-touch pointers, gamepad) between ticks and latches them into an immutable `InputFrame` at Phase 1.
- Supports named action bindings (`ctx.input.bind("jump", ["Space", "ArrowUp"])`), `pressed(action)`, `justPressed(action)`, `justReleased(action)`, `axis(neg, pos)`.
- Supports unified multi-touch/mouse pointers (`ctx.input.pointers`: `{ id, x, y, worldX, worldY, down, justPressed, justReleased }[]`) so games work on desktop and mobile browsers without separate code paths.
- Records `InputFrame[]` for deterministic replay testing.

---

## 6. Audio System (`AudioManager` + `AudioBackend`)

- Bus graph: Master bus + configurable named buses (default 6: `ch0`…`ch5`; `ch0` unlimited, `ch1`…`ch5` default `maxConcurrent: 10`).
- Bus lookup accepts either immutable `id` (`"ch1"`) or current `name` (`"music"`).
- Overflow policy per bus: `"reject"` (drop new sound) or `"stealOldest"` (stop oldest active voice on that bus).
- `SoundComplex` evaluates declarative transitions (`"immediate" | "onClipEnd"`, optional `fadeMs`) inside `AudioManager` when `AudioBackend.onVoiceEnded` fires or when `ctx.audio.transition(...)` is called.
- Headless tests inject `NullAudioBackend` or `RecordingAudioBackend` to assert exact voice commands and deterministically trigger `simulateVoiceEnded(voiceId)`.

---

## 7. Animation System

- Runs entirely inside `@tripleu/runtime` during Phase 6:
  - **Spritesheet animations:** Named clips with cell size, row/frame list, FPS, playback mode (`"loop" | "reset" | "stopAtLast" | "reverse"`). Emits `anim:frame` and `anim:finished`.
  - **Transform tweens:** Declarative or script-started tweens on `x`, `y`, `rotation`, `scaleX`, `scaleY`, `skewX`, `skewY`, `pivotX`, `pivotY`, `anchorX`, `anchorY`, `alpha` (and `tilePositionX`/`tilePositionY` on `EntityTilingSprite`) with easing (`linear`, `easeIn`, `easeOut`, `easeInOut`), duration (in seconds or ticks), and loop/ping-pong modes.

---

## 8. Physics & Collision (`PhysicsAdapter`)

- **Default (`SimplePhysicsAdapter`, zero deps):**
  - Shapes: Axis-aligned box (`box`) and circle (`circle`), positioned from world transform.
  - Collision filtering via 32-bit `layer` and `mask` bitmasks.
  - Supports `isTrigger` (overlap events only) vs. solid overlap resolution, plus `overlapBox`, `overlapCircle`, and `raycast` queries.
- **Optional (`@tripleu/physics-rapier`):** Implements the same `PhysicsAdapter` interface and emits identical `physics:enter` / `physics:stay` / `physics:exit` events.
- **Disabled (`NullPhysicsAdapter`):** Zero-overhead no-op.

---

## 9. Module LLD Order

Each module receives a frozen LLD using [`docs/lld/TEMPLATE.md`](lld/TEMPLATE.md) before implementation, in dependency order:

1. `TickRateManager`
2. `EventBus` & `TimerManager`
3. `Node` / `Scene` / `Entity` / `EntitySprite` / `EntityTilingSprite` / `EntityText` / `Camera`
4. `ScriptHost` & `ScriptContext`
5. `InputManager`
6. `RenderSnapshot` & `AssetRenderManager` (`@tripleu/renderer-pixi`)
7. `AudioManager`, `SoundBasic`, `SoundComplex` & `@tripleu/audio-webaudio`
8. `PhysicsAdapter` & `SimplePhysicsAdapter` (+ `@tripleu/physics-rapier` in v0.7)
9. `Serialization` (`.u3proj`, `.u3scene.json`, `SceneInstance`, `assets.gen.ts`)
10. `AnimationSystem` (spritesheet + transform tweens)
11. `CoreSysGrid` & `CoreSysGridSeq`
12. `StorageAdapter` & `PlatformAdapter`
