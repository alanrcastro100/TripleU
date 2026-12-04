# LLD: `SoundComplex` Declarative Audio State Machine & Object Editor Audio UI

- **Packages:** `@tripleu/runtime` (`SoundComplex`, `AudioManager`, `Engine`, `serializers.ts`) & `apps/editor` (`object-editor.ts`, `ObjectEditorPanel.tsx`, `HierarchyPanel.tsx`)
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-005`](../adrs/ADR-005-bus-audio-and-headless-backend.md)
- **Extends:** [`09-audio-system.md`](09-audio-system.md), [`19-editor-object-editor.md`](19-editor-object-editor.md)

---

## 1. Purpose
Implements `SoundComplex` — a deterministic, declarative multi-clip audio state machine (e.g. `intro → loop → combat → outro`) inside `@tripleu/runtime` driven by `AudioManager` and `ctx.audio.transition()` — plus Object Editor audio authoring UI (US-O2) in `apps/editor` for both `SoundBasic` and `SoundComplex`.

## 2. Public API Signatures

```ts
// packages/runtime/src/scene/Sound.ts (v0.6 additions)

export type SoundTransitionMode = "immediate" | "onClipEnd";

export interface SoundComplexStateConfig {
  readonly assetId: string;
  readonly loop?: boolean;                     // Default: false
  readonly volume?: number;                    // Multiplied with node.volume, in [0, 1] (default: 1)
  /** Automatic next state when this state's clip ends naturally (e.g. intro -> loop). */
  readonly onClipEnd?: string;
  /** Default transition mode when entering this state via transition() (default: "immediate"). */
  readonly transitionMode?: SoundTransitionMode;
  /** Default crossfade duration in ms when entering this state (default: 0). */
  readonly fadeMs?: number;
}

export interface SoundComplexOptions {
  readonly busId?: string;        // Default: "ch1" (music)
  readonly volume?: number;       // Default: 1
  readonly autoplay?: boolean;    // Default: false
  readonly initialState?: string; // State started on autoplay
  readonly states?: Readonly<Record<string, SoundComplexStateConfig>>;
}

export class SoundComplex extends Sound {
  autoplay: boolean;
  initialState: string | null;
  readonly states: Record<string, SoundComplexStateConfig>;

  constructor(id: string, name?: string, opts?: SoundComplexOptions);

  defineState(name: string, config: SoundComplexStateConfig): void;
}
```

```ts
// packages/runtime/src/audio/AudioManager.ts (v0.6 additions)

export class UnknownSoundStateError extends Error {
  readonly soundId: string;
  readonly stateName: string;
  constructor(soundId: string, stateName: string);
}

export interface AudioStateChangedPayload {
  readonly soundId: string;
  readonly fromState: string | null;
  readonly toState: string;
  readonly voiceId: string | null;
}

export interface SoundTransitionOptions {
  readonly fadeMs?: number;
  readonly mode?: SoundTransitionMode;
}

export class AudioManager implements AudioApi {
  /** Registers a SoundComplex node for state-machine management (called by Engine on scene load/spawn). */
  registerSoundComplex(sound: SoundComplex): void;

  /** Unregisters a SoundComplex node and stops its active voice (called on unload/destroy/dispose). */
  unregisterSoundComplex(soundId: string, fadeOutMs?: number): void;

  /** Starts a registered SoundComplex in its initialState (or explicit stateName). */
  startSoundComplex(soundId: string, stateName?: string): string | null;

  /** Returns the current active state name of a registered SoundComplex, or null. */
  getSoundComplexState(soundId: string): string | null;

  /**
   * Transitions a registered SoundComplex to `targetState`.
   * - `"immediate"`: fades out current voice and starts `targetState` immediately.
   * - `"onClipEnd"`: queues `targetState` to start automatically when the current voice ends
   *   (or immediately if no voice is currently playing).
   */
  transition(soundId: string, targetState: string, opts?: SoundTransitionOptions): void;
}
```

```ts
// apps/editor/src/core/object-editor.ts (v0.6 additions)

export function createUpsertSoundStateCommand(
  sceneId: string,
  nodeId: string,
  stateName: string,
  config: SoundComplexStateConfig,
): EditorCommand;

export function createDeleteSoundStateCommand(
  sceneId: string,
  nodeId: string,
  stateName: string,
): EditorCommand;

export function createSetSoundInitialStateCommand(
  sceneId: string,
  nodeId: string,
  stateName: string | null,
): EditorCommand;
```

## 3. Data Structures & State
- **Internal `SoundComplexRuntimeState` inside `AudioManager`:**
  ```ts
  interface SoundComplexRuntimeState {
    readonly sound: SoundComplex;
    currentState: string | null;
    activeVoiceId: string | null;
    pendingTransition: { readonly targetState: string; readonly fadeMs: number } | null;
  }
  ```
- **Voice-to-SoundComplex reverse index:** `complexByVoiceId: Map<string, string>` mapping active `voiceId` → `soundId`.
- **Transition evaluation:**
  1. `transition(soundId, targetState, opts)`:
     - Look up `entry = complexSounds.get(soundId)` (throws `UnknownSoundError` if absent).
     - Look up `stateCfg = entry.sound.states[targetState]` (throws `UnknownSoundStateError` if absent).
     - Resolve `mode = opts?.mode ?? stateCfg.transitionMode ?? "immediate"` and `fadeMs = opts?.fadeMs ?? stateCfg.fadeMs ?? 0` (validated `>= 0`).
     - If `mode === "onClipEnd"` and `entry.activeVoiceId !== null`:
       - Set `entry.pendingTransition = { targetState, fadeMs }` and return.
     - Otherwise execute immediate switch:
       - Clear `entry.pendingTransition = null`.
       - If `entry.activeVoiceId !== null`, remove from `complexByVoiceId` and call `this.stop(entry.activeVoiceId, fadeMs)`.
       - Compute `effectiveVolume = clamp01(entry.sound.volume * (stateCfg.volume ?? 1))`.
       - Call `voiceId = this.play(stateCfg.assetId, { bus: entry.sound.busId, volume: effectiveVolume, loop: stateCfg.loop ?? false, ...(fadeMs > 0 ? { fadeInMs: fadeMs } : {}) })`.
       - Update `prevState = entry.currentState`, `entry.currentState = targetState`, `entry.activeVoiceId = voiceId`.
       - If `voiceId !== null`, record `complexByVoiceId.set(voiceId, soundId)`.
       - Emit `"audio:stateChanged"` on `EventBus` with `{ soundId, fromState: prevState, toState: targetState, voiceId }`.
  2. Natural clip end (`handleVoiceEnded(voiceId)`):
     - After standard voice cleanup and `"audio:trackEnded"` emission:
     - Check `soundId = complexByVoiceId.get(voiceId)`. If found:
       - Delete `voiceId` from `complexByVoiceId` and set `entry.activeVoiceId = null`.
       - If `entry.pendingTransition !== null`:
         - Consume `pending` and invoke immediate transition to `pending.targetState` with `fadeMs: pending.fadeMs`.
       - Else if `entry.currentState !== null`:
         - Check `nextState = entry.sound.states[entry.currentState]?.onClipEnd`.
         - If `nextState` is defined and exists in `entry.sound.states`, invoke immediate transition to `nextState`.
- **Engine lifecycle integration:**
  - `registerSubtreeRuntimeHooks`: registers every `SoundComplex` node with `this.audio.registerSoundComplex(node)`; if `node.autoplay && node.enabled && node.initialState`, calls `this.audio.startSoundComplex(node.id)`.
  - `loadScene()` / Phase 7 destroy / `dispose()`: unregisters destroyed/unloaded `SoundComplex` nodes so voices stop cleanly and never leak across scene switches.
- **Serialization & Contract (`docs/01-contracts.md`):**
  - `SerializedNode` adds `initialState?: string` and `states?: Readonly<Record<string, SoundComplexStateConfig>>`.
  - `parseSceneDocument` validates `states` entries (`assetId` non-empty string, `volume` in `[0, 1]`, valid `transitionMode`, `fadeMs >= 0`) and `onClipEnd` references.
  - `buildSceneFromDocument` validates every state's `assetId` as `type: "audio"` in `manifest.assets` (throwing `MissingAssetError` if missing) and instantiates `SoundComplex`.
- **Editor UI (`ObjectEditorPanel.tsx` + `HierarchyPanel.tsx`):**
  - `HierarchyPanel` includes `"SoundComplex"` in `CREATABLE_TYPES`.
  - `ObjectEditorPanel` lists `SoundBasic` and `SoundComplex` nodes in its node selector and renders an **Audio** tab:
    - `SoundBasic`: `busId` (from `manifest.settings.audio.buses`), `assetId`, `volume`, `loop`, `autoplay`.
    - `SoundComplex`: `busId`, `volume`, `autoplay`, `initialState`, and states list with Add / Edit / Delete (`stateName`, `assetId`, `loop`, `onClipEnd`, `transitionMode`, `fadeMs`).

## 4. Invariants
1. **Headless determinism:** Full `intro → loop → combat → outro` state transitions run in Node Vitest via `RecordingAudioBackend.simulateVoiceEnded(voiceId)` with zero DOM/Web Audio imports.
2. **No orphaned voices:** Unloading a scene, destroying a `SoundComplex` node, or transitioning states always stops the prior active voice and cleans up `complexByVoiceId`.
3. **Manifest integrity:** Every `SoundComplex` state's `assetId` is validated against `manifest.assets` (`type: "audio"`).
4. **Contract alignment:** `docs/01-contracts.md` documents `SoundComplex`'s `initialState` and `states` schema in the same commit.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `transition(unknownId, ...)` | `UnknownSoundError` | Includes `soundId` |
| `transition(soundId, unknownState)` | `UnknownSoundStateError` | Includes `soundId` and `stateName` |
| `fadeMs < 0` or non-finite | `RangeError` | Includes received `fadeMs` |
| `SoundComplex` state references missing/non-audio `assetId` | `MissingAssetError` | Includes `assetId` and node ID |
| Malformed `states` in `.u3scene.json` | `SchemaValidationError` | Exact JSON path |

## 6. Example Usage

```ts
// Declarative intro -> loop -> combat -> outro state machine:
const bgm = new SoundComplex("bgm_boss", "BossBGM", {
  busId: "music",
  volume: 0.9,
  autoplay: true,
  initialState: "intro",
  states: {
    intro:  { assetId: Assets.audio.bossIntro,  loop: false, onClipEnd: "loop" },
    loop:   { assetId: Assets.audio.bossLoop,   loop: true },
    combat: { assetId: Assets.audio.bossCombat, loop: true, fadeMs: 250 },
    outro:  { assetId: Assets.audio.bossOutro,  loop: false, fadeMs: 300 },
  },
});

// Inside a script:
ctx.audio.transition("bgm_boss", "combat", { fadeMs: 250 });
ctx.audio.transition("bgm_boss", "outro", { mode: "onClipEnd", fadeMs: 300 });
```

## 7. Non-Goals
- Beat-quantized / BPM bar-grid synchronization (post-v1.0).
- DSP audio effects (`effects[]` reverb/EQ filters — post-v1.0).

## 8. Acceptance Tests (Vitest)
Colocated in `packages/runtime/src/audio/SoundComplex.test.ts` and `apps/editor/src/core/object-editor.test.ts`:
- [ ] **v0.6 Exit Criterion 1:** Full `intro → loop → combat → outro` lifecycle passes headless `RecordingAudioBackend` tests (auto-advancing `intro → loop` via `simulateVoiceEnded`, immediate `loop → combat` with fade, `onClipEnd` queued `combat → outro`, and clean silent end after `outro`).
- [ ] Emits `"audio:stateChanged"` payloads in exact order on every transition.
- [ ] Throws `UnknownSoundError` and `UnknownSoundStateError` on invalid IDs/states, and `MissingAssetError` on missing audio UUIDs.
- [ ] `Engine.loadScene()` and `ctx.scenes.destroy()` cleanly unregister and stop active `SoundComplex` voices.
- [ ] `createUpsertSoundStateCommand`, `createDeleteSoundStateCommand`, and `createSetSoundInitialStateCommand` apply and revert cleanly through `EditorDocument` undo/redo.
