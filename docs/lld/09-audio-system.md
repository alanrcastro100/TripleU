# LLD: Audio System (`AudioManager`, `SoundBasic`, `RecordingAudioBackend`, `@tripleu/audio-webaudio`)

- **Packages:** `@tripleu/runtime` (`AudioManager`, `Sound`, `SoundBasic`, `RecordingAudioBackend`) and `@tripleu/audio-webaudio` (`WebAudioBackend`)
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-005`](../adrs/ADR-005-bus-audio-and-headless-backend.md)

---

## 1. Purpose
Splits deterministic audio bus management, concurrency policies, and scene audio nodes (`@tripleu/runtime`) from Web Audio API hardware playback (`@tripleu/audio-webaudio`). Headless Node tests inject `NullAudioBackend` or `RecordingAudioBackend` to assert exact voice commands, bus overflow behavior (`reject` / `stealOldest`), and `audio:trackEnded` events without a browser.

## 2. Public API Signatures

```ts
// packages/runtime/src/audio/AudioManager.ts

import type { EventBus } from "../core/EventBus.js";
import type { AudioBackend } from "../platform/adapters.js";
import type { AudioApi, AudioPlayOptions } from "../scripting/ScriptContext.js";
import type { AudioBusConfig, ProjectManifest } from "../serialization/serializers.js";

export class UnknownAudioBusError extends Error {
  readonly busIdOrName: string;
  constructor(busIdOrName: string);
}

export class UnknownSoundError extends Error {
  readonly soundId: string;
  constructor(soundId: string);
}

export interface AudioTrackEndedPayload {
  readonly voiceId: string;
  readonly assetId: string;
  readonly busId: string;
}

export interface AudioManagerOptions {
  readonly backend: AudioBackend;
  readonly buses?: readonly AudioBusConfig[];
  readonly events?: EventBus;
  readonly manifest?: ProjectManifest;
}

export const DEFAULT_AUDIO_BUSES: readonly AudioBusConfig[];

export class AudioManager implements AudioApi {
  constructor(options: AudioManagerOptions);

  /**
   * Starts a voice on the target bus (defaults to `"sfx"` if present, else `"ch0"`).
   * Returns deterministic voice ID (`"voice_1"`, `"voice_2"`, ...), or `null` if
   * rejected by the bus's `onOverflow: "reject"` policy.
   */
  play(assetId: string, opts?: AudioPlayOptions): string | null;

  /** Stops an active voice (no-op if already ended/unknown). */
  stop(voiceId: string, fadeOutMs?: number): void;

  /** Stops all active voices on the specified bus. */
  stopBus(busIdOrName: string, fadeOutMs?: number): void;

  /** Stops all active voices across all buses. */
  stopAll(fadeOutMs?: number): void;

  /**
   * Transitions a registered SoundComplex node (implemented in v0.6).
   * In v0.2, throws UnknownSoundError for unregistered sound IDs.
   */
  transition(soundId: string, state: string, opts?: { fadeMs?: number }): void;

  /** Sets bus volume in `[0, 1]` and forwards to `AudioBackend.setBusGain`. */
  setBusVolume(busIdOrName: string, volume: number): void;

  /** Sets bus mute flag and forwards to `AudioBackend.setBusMute`. */
  setBusMute(busIdOrName: string, mute: boolean): void;

  /** Resolves a canonical bus ID from either immutable `id` or editable `name`. */
  resolveBusId(busIdOrName: string): string;

  /** Returns active voice count on a bus (for diagnostics & tests). */
  getActiveVoiceCount(busIdOrName: string): number;

  /** Unsubscribes backend callbacks, stops voices, and disposes the backend. */
  dispose(): void;
}
```

```ts
// packages/runtime/src/audio/RecordingAudioBackend.ts

import type { AudioBackend } from "../platform/adapters.js";

export type RecordedAudioCommand =
  | {
      readonly type: "playVoice";
      readonly voiceId: string;
      readonly assetId: string;
      readonly busId: string;
      readonly opts: { readonly volume: number; readonly loop: boolean; readonly fadeInMs?: number };
    }
  | { readonly type: "stopVoice"; readonly voiceId: string; readonly fadeOutMs?: number }
  | { readonly type: "setBusGain"; readonly busId: string; readonly volume: number }
  | { readonly type: "setBusMute"; readonly busId: string; readonly mute: boolean }
  | { readonly type: "dispose" };

export class RecordingAudioBackend implements AudioBackend {
  getCommands(): readonly RecordedAudioCommand[];
  clear(): void;

  /** Deterministically triggers registered `onVoiceEnded` callbacks in tests. */
  simulateVoiceEnded(voiceId: string): void;

  playVoice(
    voiceId: string,
    assetId: string,
    busId: string,
    opts: { volume: number; loop: boolean; fadeInMs?: number },
  ): void;
  stopVoice(voiceId: string, fadeOutMs?: number): void;
  setBusGain(busId: string, volume: number): void;
  setBusMute(busId: string, mute: boolean): void;
  onVoiceEnded(cb: (voiceId: string) => void): () => void;
  dispose(): void;
}
```

```ts
// packages/runtime/src/scene/Sound.ts

import { Node } from "./Node.js";

export abstract class Sound extends Node {
  busId: string;
  volume: number;

  constructor(id: string, name?: string, busId?: string, volume?: number);
}

export class SoundBasic extends Sound {
  assetId: string;
  loop: boolean;
  autoplay: boolean;

  constructor(
    id: string,
    name?: string,
    assetId?: string,
    opts?: { busId?: string; volume?: number; loop?: boolean; autoplay?: boolean },
  );
}
```

```ts
// packages/audio-webaudio/src/WebAudioBackend.ts

import type { AudioBackend, AudioBusConfig, ProjectManifest } from "@tripleu/runtime";

export interface WebAudioBackendOptions {
  readonly buses?: readonly AudioBusConfig[];
  /** Optional existing AudioContext (otherwise lazily created). */
  readonly audioContext?: AudioContext;
  /** EventTarget for mobile gesture-unlock listeners (default: `window`). */
  readonly unlockTarget?: EventTarget | null;
  /** Optional URL resolver for manifest audio paths. */
  readonly resolveAssetUrl?: (assetId: string, relativePath: string) => string;
}

export class WebAudioBackend implements AudioBackend {
  constructor(options?: WebAudioBackendOptions);

  /** True once the underlying AudioContext is in `"running"` state. */
  get unlocked(): boolean;

  /** Attempts to create/resume the AudioContext (safe to call from user gesture). */
  unlock(): Promise<void>;

  /** Fetches and decodes all `"audio"` assets in `manifest.assets`. */
  loadAssets(manifest: ProjectManifest, baseUrl?: string): Promise<void>;

  /** Registers a pre-decoded AudioBuffer directly (useful for custom loaders/tests). */
  registerBuffer(assetId: string, buffer: AudioBuffer): void;

  playVoice(
    voiceId: string,
    assetId: string,
    busId: string,
    opts: { volume: number; loop: boolean; fadeInMs?: number },
  ): void;
  stopVoice(voiceId: string, fadeOutMs?: number): void;
  setBusGain(busId: string, volume: number): void;
  setBusMute(busId: string, mute: boolean): void;
  onVoiceEnded(cb: (voiceId: string) => void): () => void;
  dispose(): void;
}
```

## 3. Data Structures & State
- **`AudioManager`:**
  - `busesById: Map<string, BusRuntimeState>` where `BusRuntimeState` holds `{ config, volume, mute, activeVoiceIds: string[] }` (`activeVoiceIds` is maintained in FIFO creation order so `activeVoiceIds[0]` is always the oldest active voice).
  - `busIdByName: Map<string, string>` mapping editable bus `name` → canonical `id`.
  - `voices: Map<string, { assetId: string; busId: string }>` tracking all currently playing voices.
  - `nextVoiceId = 1` monotonic counter generating `"voice_1"`, `"voice_2"`, … (reset only on new `AudioManager` instance).
  - On construction, initializes backend gain & mute for every configured bus (`setBusGain`, `setBusMute`).
- **`Engine` integration:**
  - `Engine` owns `readonly audio: AudioManager` (constructed from `manifest.settings.audio?.buses ?? DEFAULT_AUDIO_BUSES`, `audioBackend`, `events`, `manifest`) and passes it as `ScriptContext.audio`.
  - `parseProjectManifest` validates `settings.audio.buses` when present (checking unique `id`, unique `name`, `volume ∈ [0, 1]`, boolean `mute`, `maxConcurrent: null | positive integer`, `onOverflow: "reject" | "stealOldest"`).
  - `buildSceneFromDocument` instantiates `SoundBasic` nodes (validating `assetId` as `type: "audio"`). On scene load, `Engine` starts `SoundBasic` nodes with `autoplay: true` and tracks their voice IDs so `loadScene()` / `dispose()` stops them cleanly.
- **`WebAudioBackend`:**
  - Gain graph: `source (AudioBufferSourceNode)` → `voiceGain (GainNode)` → `busGain (GainNode)` → `masterGain (ch0 GainNode)` → `audioContext.destination`.
  - Mobile gesture-unlock: attaches passive `pointerdown`, `touchstart`, and `keydown` listeners on `unlockTarget`; on first gesture, calls `audioContext.resume()`, removes listeners, and starts any pending looping voices queued while suspended (non-looping one-shots queued while suspended are dropped rather than bursting belatedly after unlock).
  - Voice `onended`: removes voice from active map and notifies `onVoiceEnded` callbacks **only** on natural playback completion (not when explicitly stopped via `stopVoice`, avoiding duplicate cleanup).

## 4. Invariants
1. **Zero DOM / Web Audio in `@tripleu/runtime`:** `AudioManager`, `SoundBasic`, and `RecordingAudioBackend` have zero browser/DOM imports and run headless in Node Vitest.
2. **Deterministic voice IDs:** Voice IDs follow `"voice_1"`, `"voice_2"`, … monotonically without `Math.random` or `crypto.randomUUID`.
3. **Dual bus lookup:** Every bus-targeted method accepts either canonical `id` (`"ch2"`) or editable `name` (`"sfx"`).
4. **Overflow determinism:**
   - `maxConcurrent === null` allows unlimited concurrent voices.
   - When `activeVoiceIds.length >= maxConcurrent`:
     - `"reject"` drops the new sound and returns `null` (no `playVoice` call emitted).
     - `"stealOldest"` stops `activeVoiceIds[0]` (`backend.stopVoice(oldestId, 0)`), removes it from tracking, and then plays the new voice.
5. **Voice lifecycle consistency:** Calling `stop(voiceId)` removes the voice immediately so bus concurrency slots free up synchronously within the same tick.
6. **Master bus routing:** In `WebAudioBackend`, muting or scaling `ch0` (master) affects all child buses (`ch1`…`chN`).

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| Unknown bus `id` or `name` passed to `play` / `setBusVolume` / `setBusMute` / `stopBus` | `UnknownAudioBusError` | Includes received `busIdOrName` |
| `volume` is non-finite or outside `[0, 1]` | `RangeError` | `"Audio volume must be a finite number in [0, 1]"` |
| `fadeInMs` / `fadeOutMs` is non-finite or `< 0` | `RangeError` | `"Audio fade duration must be a non-negative finite number"` |
| `assetId` missing from `manifest.assets` or not `type: "audio"` | `MissingAssetError` | Includes `assetId` |
| `transition(soundId, ...)` called for unknown sound ID | `UnknownSoundError` | Includes `soundId` |
| Malformed `settings.audio.buses` in `.u3proj` | `SchemaValidationError` | Exact JSON path (e.g. `$.settings.audio.buses[2].maxConcurrent`) |

## 6. Example Usage

```ts
// Headless test usage
const backend = new RecordingAudioBackend();
const audio = new AudioManager({ backend, events });

const v1 = audio.play(Assets.audio.jump, { bus: "sfx", volume: 0.9 });
audio.setBusVolume("ch2", 0.5);
backend.simulateVoiceEnded(v1!); // Emits "audio:trackEnded" on EventBus
```

```ts
// Browser usage
const audioBackend = new WebAudioBackend({
  buses: manifest.settings.audio?.buses,
});
await audioBackend.loadAssets(manifest, "/assets");

const engine = new Engine({ manifest, scenes, scripts, audioBackend });
```

## 7. Non-Goals
- `SoundComplex` declarative state machine and `ctx.audio.transition()` state transitions (scheduled for v0.6).
- Audio effects chain (`effects[]` DSP filters like reverb/EQ — post-v1.0).
- Spatial 3D/stereo panning (not in v1.0 spec).

## 8. Acceptance Tests (Vitest)
Colocated in `packages/runtime/src/audio/AudioManager.test.ts`:
- [ ] Resolves buses by both canonical `id` (`"ch2"`) and editable `name` (`"sfx"`), and throws `UnknownAudioBusError` on invalid bus.
- [ ] Enforces `onOverflow: "reject"` — returns `null` when bus is at `maxConcurrent` and does not emit `playVoice`.
- [ ] Enforces `onOverflow: "stealOldest"` — emits `stopVoice` for the oldest active voice before emitting `playVoice` for the new voice.
- [ ] Allows unlimited concurrent voices when `maxConcurrent: null` (default `ch0`).
- [ ] Frees bus concurrency slot and emits `audio:trackEnded` when `RecordingAudioBackend.simulateVoiceEnded(voiceId)` is triggered.
- [ ] `stop(voiceId)`, `stopBus()`, and `stopAll()` emit matching `stopVoice` commands and free slots immediately.
- [ ] Validates volume range `[0, 1]` and asset manifest membership (`MissingAssetError`).
- [ ] `SoundBasic` deserializes via `buildSceneFromDocument`, autoplays when `autoplay: true`, and stops on `Engine.loadScene()` / `Engine.dispose()`.
