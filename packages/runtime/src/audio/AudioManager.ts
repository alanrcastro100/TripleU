import type { EventBus } from "../core/EventBus.js";
import type { AudioBackend } from "../platform/adapters.js";
import type { SoundComplex, SoundTransitionMode } from "../scene/Sound.js";
import type { AudioApi, AudioPlayOptions } from "../scripting/ScriptContext.js";
import { MissingAssetError } from "../serialization/errors.js";
import type { AudioBusConfig, ProjectManifest } from "../serialization/serializers.js";

export class UnknownAudioBusError extends Error {
  readonly busIdOrName: string;

  constructor(busIdOrName: string) {
    super(`Unknown audio bus "${busIdOrName}"`);
    this.name = "UnknownAudioBusError";
    this.busIdOrName = busIdOrName;
  }
}

export class UnknownSoundError extends Error {
  readonly soundId: string;

  constructor(soundId: string) {
    super(`Unknown sound "${soundId}"`);
    this.name = "UnknownSoundError";
    this.soundId = soundId;
  }
}

export class UnknownSoundStateError extends Error {
  readonly soundId: string;
  readonly stateName: string;

  constructor(soundId: string, stateName: string) {
    super(`Unknown state "${stateName}" on SoundComplex "${soundId}"`);
    this.name = "UnknownSoundStateError";
    this.soundId = soundId;
    this.stateName = stateName;
  }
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

export const DEFAULT_AUDIO_BUSES: readonly AudioBusConfig[] = Object.freeze([
  Object.freeze({
    id: "ch0",
    name: "master",
    volume: 1.0,
    mute: false,
    maxConcurrent: null,
    onOverflow: "stealOldest" as const,
    effects: Object.freeze([]),
  }),
  Object.freeze({
    id: "ch1",
    name: "music",
    volume: 0.8,
    mute: false,
    maxConcurrent: 10,
    onOverflow: "stealOldest" as const,
    effects: Object.freeze([]),
  }),
  Object.freeze({
    id: "ch2",
    name: "sfx",
    volume: 1.0,
    mute: false,
    maxConcurrent: 10,
    onOverflow: "reject" as const,
    effects: Object.freeze([]),
  }),
  Object.freeze({
    id: "ch3",
    name: "ui",
    volume: 1.0,
    mute: false,
    maxConcurrent: 10,
    onOverflow: "stealOldest" as const,
    effects: Object.freeze([]),
  }),
  Object.freeze({
    id: "ch4",
    name: "voice",
    volume: 1.0,
    mute: false,
    maxConcurrent: 10,
    onOverflow: "stealOldest" as const,
    effects: Object.freeze([]),
  }),
  Object.freeze({
    id: "ch5",
    name: "amb",
    volume: 0.7,
    mute: false,
    maxConcurrent: 10,
    onOverflow: "stealOldest" as const,
    effects: Object.freeze([]),
  }),
]);

interface BusRuntimeState {
  readonly config: AudioBusConfig;
  volume: number;
  mute: boolean;
  readonly activeVoiceIds: string[];
}

interface ActiveVoiceRecord {
  readonly assetId: string;
  readonly busId: string;
}

interface SoundComplexRuntimeState {
  readonly sound: SoundComplex;
  currentState: string | null;
  activeVoiceId: string | null;
  pendingTransition: { readonly targetState: string; readonly fadeMs: number } | null;
}

function assertVolume(volume: number): void {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new RangeError(
      `Audio volume must be a finite number in [0, 1] (received ${volume})`,
    );
  }
}

function assertFadeMs(fadeMs: number | undefined): void {
  if (fadeMs !== undefined && (!Number.isFinite(fadeMs) || fadeMs < 0)) {
    throw new RangeError(
      `Audio fade duration must be a non-negative finite number (received ${fadeMs})`,
    );
  }
}

export class AudioManager implements AudioApi {
  private readonly backend: AudioBackend;
  private readonly events: EventBus | undefined;
  private readonly manifest: ProjectManifest | undefined;
  private readonly busesById = new Map<string, BusRuntimeState>();
  private readonly busIdByName = new Map<string, string>();
  private readonly voices = new Map<string, ActiveVoiceRecord>();
  private readonly complexSounds = new Map<string, SoundComplexRuntimeState>();
  private readonly complexByVoiceId = new Map<string, string>();
  private readonly unsubVoiceEnded: () => void;
  private readonly defaultBusId: string;
  private nextVoiceId = 1;
  private disposed = false;

  constructor(options: AudioManagerOptions) {
    this.backend = options.backend;
    this.events = options.events;
    this.manifest = options.manifest;

    const busList = options.buses && options.buses.length > 0 ? options.buses : DEFAULT_AUDIO_BUSES;
    for (const cfg of busList) {
      assertVolume(cfg.volume);
      const state: BusRuntimeState = {
        config: cfg,
        volume: cfg.volume,
        mute: cfg.mute,
        activeVoiceIds: [],
      };
      this.busesById.set(cfg.id, state);
      this.busIdByName.set(cfg.name, cfg.id);
      this.backend.setBusGain(cfg.id, cfg.volume);
      this.backend.setBusMute(cfg.id, cfg.mute);
    }

    if (this.busIdByName.has("sfx")) {
      this.defaultBusId = this.busIdByName.get("sfx")!;
    } else if (this.busesById.has("ch0")) {
      this.defaultBusId = "ch0";
    } else {
      this.defaultBusId = busList[0]!.id;
    }

    this.unsubVoiceEnded = this.backend.onVoiceEnded((voiceId) => {
      this.handleVoiceEnded(voiceId);
    });
  }

  resolveBusId(busIdOrName: string): string {
    if (this.busesById.has(busIdOrName)) {
      return busIdOrName;
    }
    const mapped = this.busIdByName.get(busIdOrName);
    if (mapped !== undefined) {
      return mapped;
    }
    throw new UnknownAudioBusError(busIdOrName);
  }

  getActiveVoiceCount(busIdOrName: string): number {
    const busId = this.resolveBusId(busIdOrName);
    return this.busesById.get(busId)!.activeVoiceIds.length;
  }

  play(assetId: string, opts?: AudioPlayOptions): string | null {
    if (this.manifest) {
      const entry = this.manifest.assets[assetId];
      if (!entry || entry.type !== "audio") {
        throw new MissingAssetError(
          assetId,
          entry
            ? `asset type "${entry.type}" is not "audio"`
            : "audio asset not found in manifest",
        );
      }
    }

    const volume = opts?.volume ?? 1;
    assertVolume(volume);
    assertFadeMs(opts?.fadeInMs);

    const busId = opts?.bus !== undefined ? this.resolveBusId(opts.bus) : this.defaultBusId;
    const bus = this.busesById.get(busId)!;

    const limit = bus.config.maxConcurrent;
    if (limit !== null && bus.activeVoiceIds.length >= limit) {
      if (bus.config.onOverflow === "reject") {
        return null;
      }
      // stealOldest
      const oldestId = bus.activeVoiceIds.shift();
      if (oldestId !== undefined) {
        this.voices.delete(oldestId);
        this.backend.stopVoice(oldestId, 0);
      }
    }

    const voiceId = `voice_${this.nextVoiceId++}`;
    bus.activeVoiceIds.push(voiceId);
    this.voices.set(voiceId, { assetId, busId });

    this.backend.playVoice(voiceId, assetId, busId, {
      volume,
      loop: opts?.loop ?? false,
      ...(opts?.fadeInMs !== undefined ? { fadeInMs: opts.fadeInMs } : {}),
    });

    return voiceId;
  }

  stop(voiceId: string, fadeOutMs?: number): void {
    assertFadeMs(fadeOutMs);
    const record = this.voices.get(voiceId);
    if (!record) return;

    this.removeVoiceTracking(voiceId, record.busId);
    this.backend.stopVoice(voiceId, fadeOutMs);
  }

  stopBus(busIdOrName: string, fadeOutMs?: number): void {
    assertFadeMs(fadeOutMs);
    const busId = this.resolveBusId(busIdOrName);
    const bus = this.busesById.get(busId)!;
    const toStop = bus.activeVoiceIds.splice(0, bus.activeVoiceIds.length);
    for (const voiceId of toStop) {
      this.voices.delete(voiceId);
      this.backend.stopVoice(voiceId, fadeOutMs);
    }
  }

  stopAll(fadeOutMs?: number): void {
    assertFadeMs(fadeOutMs);
    for (const bus of this.busesById.values()) {
      const toStop = bus.activeVoiceIds.splice(0, bus.activeVoiceIds.length);
      for (const voiceId of toStop) {
        this.voices.delete(voiceId);
        this.backend.stopVoice(voiceId, fadeOutMs);
      }
    }
  }

  registerSoundComplex(sound: SoundComplex): void {
    this.unregisterSoundComplex(sound.id, 0);
    this.complexSounds.set(sound.id, {
      sound,
      currentState: null,
      activeVoiceId: null,
      pendingTransition: null,
    });
  }

  unregisterSoundComplex(soundId: string, fadeOutMs = 0): void {
    const entry = this.complexSounds.get(soundId);
    if (!entry) return;
    if (entry.activeVoiceId !== null) {
      const vid = entry.activeVoiceId;
      this.complexByVoiceId.delete(vid);
      entry.activeVoiceId = null;
      this.stop(vid, fadeOutMs);
    }
    entry.pendingTransition = null;
    this.complexSounds.delete(soundId);
  }

  startSoundComplex(soundId: string, stateName?: string): string | null {
    const entry = this.complexSounds.get(soundId);
    if (!entry) {
      throw new UnknownSoundError(soundId);
    }
    const target = stateName ?? entry.sound.initialState;
    if (!target) {
      return null;
    }
    this.applyImmediateTransition(entry, target, entry.sound.states[target]?.fadeMs ?? 0);
    return entry.activeVoiceId;
  }

  getSoundComplexState(soundId: string): string | null {
    return this.complexSounds.get(soundId)?.currentState ?? null;
  }

  transition(soundId: string, state: string, opts?: SoundTransitionOptions): void {
    const entry = this.complexSounds.get(soundId);
    if (!entry) {
      throw new UnknownSoundError(soundId);
    }
    const stateCfg = entry.sound.states[state];
    if (!stateCfg) {
      throw new UnknownSoundStateError(soundId, state);
    }

    const fadeMs = opts?.fadeMs ?? stateCfg.fadeMs ?? 0;
    assertFadeMs(fadeMs);
    const mode: SoundTransitionMode = opts?.mode ?? stateCfg.transitionMode ?? "immediate";

    if (mode === "onClipEnd" && entry.activeVoiceId !== null) {
      entry.pendingTransition = { targetState: state, fadeMs };
      return;
    }

    this.applyImmediateTransition(entry, state, fadeMs);
  }

  setBusVolume(busIdOrName: string, volume: number): void {
    assertVolume(volume);
    const busId = this.resolveBusId(busIdOrName);
    const bus = this.busesById.get(busId)!;
    bus.volume = volume;
    this.backend.setBusGain(busId, volume);
  }

  setBusMute(busIdOrName: string, mute: boolean): void {
    const busId = this.resolveBusId(busIdOrName);
    const bus = this.busesById.get(busId)!;
    bus.mute = mute;
    this.backend.setBusMute(busId, mute);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubVoiceEnded();
    this.complexSounds.clear();
    this.complexByVoiceId.clear();
    this.stopAll(0);
    this.backend.dispose();
  }

  private applyImmediateTransition(
    entry: SoundComplexRuntimeState,
    targetState: string,
    fadeMs: number,
  ): void {
    const stateCfg = entry.sound.states[targetState];
    if (!stateCfg) {
      throw new UnknownSoundStateError(entry.sound.id, targetState);
    }

    entry.pendingTransition = null;
    if (entry.activeVoiceId !== null) {
      const prevVoice = entry.activeVoiceId;
      this.complexByVoiceId.delete(prevVoice);
      entry.activeVoiceId = null;
      this.stop(prevVoice, fadeMs);
    }

    const rawVol = entry.sound.volume * (stateCfg.volume ?? 1);
    const effectiveVolume = rawVol < 0 ? 0 : rawVol > 1 ? 1 : rawVol;
    const voiceId = this.play(stateCfg.assetId, {
      bus: entry.sound.busId,
      volume: effectiveVolume,
      loop: stateCfg.loop ?? false,
      ...(fadeMs > 0 ? { fadeInMs: fadeMs } : {}),
    });

    const prevState = entry.currentState;
    entry.currentState = targetState;
    entry.activeVoiceId = voiceId;
    if (voiceId !== null) {
      this.complexByVoiceId.set(voiceId, entry.sound.id);
    }

    if (this.events) {
      const payload: AudioStateChangedPayload = {
        soundId: entry.sound.id,
        fromState: prevState,
        toState: targetState,
        voiceId,
      };
      this.events.emit("audio:stateChanged", payload);
    }
  }

  private handleVoiceEnded(voiceId: string): void {
    const record = this.voices.get(voiceId);
    if (!record) return;
    this.removeVoiceTracking(voiceId, record.busId);
    if (this.events) {
      const payload: AudioTrackEndedPayload = {
        voiceId,
        assetId: record.assetId,
        busId: record.busId,
      };
      this.events.emit("audio:trackEnded", payload);
    }

    const soundId = this.complexByVoiceId.get(voiceId);
    if (soundId !== undefined) {
      this.complexByVoiceId.delete(voiceId);
      const entry = this.complexSounds.get(soundId);
      if (!entry) return;
      if (entry.activeVoiceId === voiceId) {
        entry.activeVoiceId = null;
      }

      if (entry.pendingTransition !== null) {
        const pending = entry.pendingTransition;
        entry.pendingTransition = null;
        this.applyImmediateTransition(entry, pending.targetState, pending.fadeMs);
      } else if (entry.currentState !== null) {
        const nextState = entry.sound.states[entry.currentState]?.onClipEnd;
        if (nextState !== undefined && entry.sound.states[nextState]) {
          const nextFade = entry.sound.states[nextState]!.fadeMs ?? 0;
          this.applyImmediateTransition(entry, nextState, nextFade);
        }
      }
    }
  }

  private removeVoiceTracking(voiceId: string, busId: string): void {
    this.voices.delete(voiceId);
    const bus = this.busesById.get(busId);
    if (!bus) return;
    const idx = bus.activeVoiceIds.indexOf(voiceId);
    if (idx !== -1) {
      bus.activeVoiceIds.splice(idx, 1);
    }
  }
}
