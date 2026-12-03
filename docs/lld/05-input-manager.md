# LLD: `InputManager` & `InputFrame`

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md)
- **Related ADRs:** [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-006`](../adrs/ADR-006-physics-adapter-and-export-targets.md)

---

## 1. Purpose
`InputManager` decouples asynchronous host input events (keyboard, mouse, multi-touch pointers, gamepad) from simulation ticks by latching them into an immutable `InputFrame` once per tick during Phase 1, enabling both replay determinism and cross-platform (desktop + mobile) controls.

## 2. Public API Signatures

```ts
// packages/runtime/src/input/InputManager.ts

export interface PointerState {
  readonly id: number;            // Stable pointer/touch ID (0 for primary mouse)
  readonly x: number;             // Logical viewport X (0..viewport.width)
  readonly y: number;             // Logical viewport Y (0..viewport.height)
  readonly worldX: number;        // Unprojected world X using active camera
  readonly worldY: number;        // Unprojected world Y using active camera
  readonly down: boolean;
  readonly justPressed: boolean;
  readonly justReleased: boolean;
}

export interface RawPointerEvent {
  readonly id: number;
  readonly x: number;             // Logical viewport X
  readonly y: number;             // Logical viewport Y
  readonly phase: "down" | "move" | "up" | "cancel";
}

export interface InputFrame {
  readonly tick: number;
  readonly keysDown: readonly string[];      // Sorted canonical KeyboardEvent.code strings
  readonly pointers: readonly PointerState[];
  readonly axes: Readonly<Record<string, number>>; // Optional gamepad axes (clamped [-1, 1])
}

export interface InputApi {
  bind(action: string, codes: readonly string[]): void;
  unbind(action: string): void;
  pressed(action: string): boolean;
  justPressed(action: string): boolean;
  justReleased(action: string): boolean;
  axis(negativeAction: string, positiveAction: string): number;
  readonly pointers: readonly PointerState[];
}

export interface CameraProjection {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rotation: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

export class InputManager implements InputApi {
  /** Host feeds raw DOM/mobile events between ticks. */
  pushKeyDown(code: string): void;
  pushKeyUp(code: string): void;
  pushPointer(event: RawPointerEvent): void;
  pushAxis(name: string, value: number): void;

  /**
   * Phase 1 (Input Latch): freezes buffered raw input into an immutable InputFrame
   * for `tick` (or consumes the next injected replay frame if in replay mode).
   */
  latch(tick: number, camera: CameraProjection): InputFrame;

  /** Replay controls */
  startRecording(): void;
  stopRecording(): readonly InputFrame[];
  loadReplay(frames: readonly InputFrame[]): void;
  clearReplay(): void;

  /** Clears all held keys, pointers, bindings, and buffers. */
  reset(): void;

  // InputApi methods
  bind(action: string, codes: readonly string[]): void;
  unbind(action: string): void;
  pressed(action: string): boolean;
  justPressed(action: string): boolean;
  justReleased(action: string): boolean;
  axis(negativeAction: string, positiveAction: string): number;
  get pointers(): readonly PointerState[];
}
```

## 3. Data Structures & State
- `bindings: Map<string, string[]>` — action name → list of input codes (e.g., `"jump" → ["Space", "ArrowUp", "KeyW"]`).
- `rawKeysDown: Set<string>` — live set updated by `pushKeyDown`/`pushKeyUp` between ticks.
- `rawPointers: Map<number, { x: number; y: number; down: boolean; justPressed: boolean; justReleased: boolean }>` — tracks active mouse/touch pointers between ticks.
- `prevKeysDown: Set<string>` & `currKeysDown: Set<string>` — latched key sets for `justPressed` (`curr && !prev`) and `justReleased` (`!curr && prev`).
- `currFrame: InputFrame` — immutable snapshot exposed during the tick.
- `recording: InputFrame[] | null` & `replayFrames: readonly InputFrame[] | null`.

## 4. Invariants
1. **Tick isolation:** Calls to `pushKeyDown`/`pushPointer` occurring mid-tick **never** mutate `currFrame` until the *next* tick's `latch()`.
2. **Short-tap preservation:** If a key is pressed and released between two ticks (fast tap), `InputManager` records a transient press flag so `justPressed` is still observed for 1 tick on the next `latch()`.
3. **Deterministic ordering:** `InputFrame.keysDown` is lexicographically sorted; `InputFrame.pointers` is sorted by `id` ascending.
4. **Screen-to-world unprojection:** `worldX`/`worldY` are computed from logical viewport `(x, y)` and `CameraProjection` (centering on `viewport/2`, dividing by `zoom`, rotating by `-camera.rotation`, adding `camera.x/y`).
5. **Replay override:** When `replayFrames` is loaded, `latch(tick, camera)` ignores live host events and reads `replayFrames[tick]` (or an empty frame if past the end).
6. **Zero DOM imports:** `InputManager` receives plain data calls (`pushKeyDown`, `pushPointer`) — DOM listeners live in the host runner/editor, never in `@tripleu/runtime`.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `bind("", [...])` or empty `codes` array | `Error` | `"Action name and codes must be non-empty"` |
| `pressed(unboundAction)` | Returns `false` (no throw) | Unbound actions safely evaluate to inactive |
| `pushAxis(name, NaN)` | `RangeError` | `"Axis value must be a finite number"` |

## 6. Example Usage

```ts
const input = new InputManager();
input.bind("right", ["ArrowRight", "KeyD"]);

input.pushKeyDown("KeyD");
const frame0 = input.latch(0, defaultCamera);
// input.pressed("right") === true
// input.justPressed("right") === true

const frame1 = input.latch(1, defaultCamera);
// input.pressed("right") === true
// input.justPressed("right") === false
```

## 7. Non-Goals
- Attaching `window.addEventListener` directly (handled by browser/Tauri host shell).
- Virtual on-screen touch joysticks (can be built as reusable `"screen"`-space UI scenes using `ctx.input.pointers`).

## 8. Acceptance Tests (Vitest)
Colocated in `InputManager.test.ts`:
- [ ] `pressed`, `justPressed`, `justReleased`, and `axis` transition accurately across consecutive `latch()` calls.
- [ ] Fast tap (down + up between ticks) is not dropped and reports `justPressed === true` on the next tick.
- [ ] Raw input pushed mid-tick does not affect queries until the next `latch()`.
- [ ] Multi-touch pointers (`id: 1`, `id: 2`) track independent positions, `down`/`justPressed`/`justReleased`, and accurate `worldX`/`worldY` under camera pan + zoom.
- [ ] Recording `InputFrame[]` and replaying via `loadReplay()` reproduces identical `pressed`/`justPressed`/`pointers` states while ignoring live input.
