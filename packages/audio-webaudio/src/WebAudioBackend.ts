import {
  DEFAULT_AUDIO_BUSES,
  type AudioBackend,
  type AudioBusConfig,
  type ProjectManifest,
} from "@tripleu/runtime";

export interface WebAudioBackendOptions {
  readonly buses?: readonly AudioBusConfig[];
  readonly audioContext?: AudioContext;
  readonly unlockTarget?: EventTarget | null;
  readonly resolveAssetUrl?: (assetId: string, relativePath: string) => string;
}

interface BusNodeState {
  gainNode: GainNode | null;
  volume: number;
  mute: boolean;
}

interface ActiveWebVoice {
  readonly source: AudioBufferSourceNode;
  readonly gainNode: GainNode;
  stoppedManually: boolean;
}

interface PendingLoopVoice {
  readonly voiceId: string;
  readonly assetId: string;
  readonly busId: string;
  readonly opts: { volume: number; loop: boolean; fadeInMs?: number };
}

const UNLOCK_EVENTS = ["pointerdown", "touchstart", "keydown"] as const;

export class WebAudioBackend implements AudioBackend {
  private ctx: AudioContext | null;
  private readonly ownsContext: boolean;
  private readonly unlockTarget: EventTarget | null;
  private readonly resolveAssetUrl: (assetId: string, relativePath: string) => string;
  private readonly buses = new Map<string, BusNodeState>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly rawBuffers = new Map<string, ArrayBuffer>();
  private readonly activeVoices = new Map<string, ActiveWebVoice>();
  private readonly pendingLoops = new Map<string, PendingLoopVoice>();
  private readonly endedListeners = new Set<(voiceId: string) => void>();
  private unlockBound: (() => void) | null = null;
  private disposed = false;

  constructor(options?: WebAudioBackendOptions) {
    this.ctx = options?.audioContext ?? null;
    this.ownsContext = options?.audioContext === undefined;
    this.unlockTarget =
      options?.unlockTarget !== undefined
        ? options.unlockTarget
        : typeof window !== "undefined"
          ? window
          : null;
    this.resolveAssetUrl =
      options?.resolveAssetUrl ?? ((_assetId, relPath) => relPath);

    const busList =
      options?.buses && options.buses.length > 0 ? options.buses : DEFAULT_AUDIO_BUSES;
    for (const cfg of busList) {
      this.buses.set(cfg.id, {
        gainNode: null,
        volume: cfg.volume,
        mute: cfg.mute,
      });
    }

    if (this.ctx) {
      this.wireBusGraph(this.ctx);
    }

    if (this.unlockTarget) {
      this.unlockBound = () => {
        void this.unlock();
      };
      for (const evt of UNLOCK_EVENTS) {
        this.unlockTarget.addEventListener(evt, this.unlockBound, { passive: true });
      }
    }
  }

  get unlocked(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }

  async unlock(): Promise<void> {
    if (this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        // Ignore resume failure if called outside user gesture
        return;
      }
    }

    if (ctx.state === "running") {
      this.removeUnlockListeners();
      await this.decodePendingRawBuffers(ctx);
      for (const pending of [...this.pendingLoops.values()]) {
        this.pendingLoops.delete(pending.voiceId);
        this.startVoice(ctx, pending.voiceId, pending.assetId, pending.busId, pending.opts);
      }
    }
  }

  async loadAssets(manifest: ProjectManifest, baseUrl = ""): Promise<void> {
    const prefix = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
    const entries = Object.entries(manifest.assets).filter(([, e]) => e.type === "audio");

    await Promise.all(
      entries.map(async ([assetId, entry]) => {
        const rawPath = this.resolveAssetUrl(assetId, entry.path);
        const url = prefix && !rawPath.startsWith("http") && !rawPath.startsWith("/")
          ? `${prefix}/${rawPath}`
          : rawPath;
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`Failed to fetch audio asset "${assetId}" from "${url}" (${res.status})`);
        }
        const arrayBuf = await res.arrayBuffer();
        const ctx = this.ctx;
        if (ctx) {
          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          this.buffers.set(assetId, decoded);
        } else {
          this.rawBuffers.set(assetId, arrayBuf);
        }
      }),
    );
  }

  registerBuffer(assetId: string, buffer: AudioBuffer): void {
    this.buffers.set(assetId, buffer);
    this.rawBuffers.delete(assetId);
  }

  playVoice(
    voiceId: string,
    assetId: string,
    busId: string,
    opts: { volume: number; loop: boolean; fadeInMs?: number },
  ): void {
    if (this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state !== "running") {
      if (opts.loop) {
        this.pendingLoops.set(voiceId, { voiceId, assetId, busId, opts });
      }
      return;
    }

    if (!this.buffers.has(assetId) && this.rawBuffers.has(assetId)) {
      void this.decodePendingRawBuffers(ctx).then(() => {
        if (!this.disposed) {
          this.startVoice(ctx, voiceId, assetId, busId, opts);
        }
      });
      return;
    }

    this.startVoice(ctx, voiceId, assetId, busId, opts);
  }

  stopVoice(voiceId: string, fadeOutMs?: number): void {
    this.pendingLoops.delete(voiceId);
    const active = this.activeVoices.get(voiceId);
    if (!active || !this.ctx) return;

    active.stoppedManually = true;
    this.activeVoices.delete(voiceId);

    const now = this.ctx.currentTime;
    const fadeSec = fadeOutMs !== undefined && fadeOutMs > 0 ? fadeOutMs / 1000 : 0;

    if (fadeSec > 0) {
      active.gainNode.gain.cancelScheduledValues(now);
      active.gainNode.gain.setValueAtTime(active.gainNode.gain.value, now);
      active.gainNode.gain.linearRampToValueAtTime(0, now + fadeSec);
      try {
        active.source.stop(now + fadeSec);
      } catch {
        // Already stopped
      }
    } else {
      try {
        active.source.stop(now);
      } catch {
        // Already stopped
      }
      active.source.disconnect();
      active.gainNode.disconnect();
    }
  }

  setBusGain(busId: string, volume: number): void {
    const state = this.getOrCreateBusState(busId);
    state.volume = volume;
    this.applyBusGain(state);
  }

  setBusMute(busId: string, mute: boolean): void {
    const state = this.getOrCreateBusState(busId);
    state.mute = mute;
    this.applyBusGain(state);
  }

  onVoiceEnded(cb: (voiceId: string) => void): () => void {
    this.endedListeners.add(cb);
    return () => {
      this.endedListeners.delete(cb);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.removeUnlockListeners();
    this.pendingLoops.clear();

    for (const voiceId of [...this.activeVoices.keys()]) {
      this.stopVoice(voiceId, 0);
    }

    for (const state of this.buses.values()) {
      state.gainNode?.disconnect();
      state.gainNode = null;
    }

    this.buffers.clear();
    this.rawBuffers.clear();
    this.endedListeners.clear();

    if (this.ctx && this.ownsContext) {
      void this.ctx.close();
    }
    this.ctx = null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      typeof globalThis !== "undefined"
        ? (globalThis.AudioContext ??
            (globalThis as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext)
        : undefined;
    if (!AudioCtx) return null;
    this.ctx = new AudioCtx();
    this.wireBusGraph(this.ctx);
    return this.ctx;
  }

  private wireBusGraph(ctx: AudioContext): void {
    let master = this.buses.get("ch0");
    if (!master) {
      master = { gainNode: null, volume: 1, mute: false };
      this.buses.set("ch0", master);
    }
    if (!master.gainNode) {
      master.gainNode = ctx.createGain();
      master.gainNode.connect(ctx.destination);
      this.applyBusGain(master);
    }

    for (const [id, state] of this.buses) {
      if (id === "ch0") continue;
      if (!state.gainNode) {
        state.gainNode = ctx.createGain();
        state.gainNode.connect(master.gainNode);
        this.applyBusGain(state);
      }
    }
  }

  private getOrCreateBusState(busId: string): BusNodeState {
    let state = this.buses.get(busId);
    if (!state) {
      state = { gainNode: null, volume: 1, mute: false };
      this.buses.set(busId, state);
      if (this.ctx) {
        this.wireBusGraph(this.ctx);
      }
    }
    return state;
  }

  private applyBusGain(state: BusNodeState): void {
    if (!state.gainNode || !this.ctx) return;
    state.gainNode.gain.setValueAtTime(state.mute ? 0 : state.volume, this.ctx.currentTime);
  }

  private async decodePendingRawBuffers(ctx: AudioContext): Promise<void> {
    if (this.rawBuffers.size === 0) return;
    const entries = [...this.rawBuffers.entries()];
    this.rawBuffers.clear();
    await Promise.all(
      entries.map(async ([assetId, buf]) => {
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        this.buffers.set(assetId, decoded);
      }),
    );
  }

  private startVoice(
    ctx: AudioContext,
    voiceId: string,
    assetId: string,
    busId: string,
    opts: { volume: number; loop: boolean; fadeInMs?: number },
  ): void {
    const buffer = this.buffers.get(assetId);
    if (!buffer) return;

    const busState = this.getOrCreateBusState(busId);
    const targetNode = busState.gainNode ?? ctx.destination;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = opts.loop;

    const gainNode = ctx.createGain();
    const now = ctx.currentTime;
    const fadeSec = opts.fadeInMs !== undefined && opts.fadeInMs > 0 ? opts.fadeInMs / 1000 : 0;
    if (fadeSec > 0) {
      gainNode.gain.setValueAtTime(0, now);
      gainNode.gain.linearRampToValueAtTime(opts.volume, now + fadeSec);
    } else {
      gainNode.gain.setValueAtTime(opts.volume, now);
    }

    source.connect(gainNode);
    gainNode.connect(targetNode);

    const record: ActiveWebVoice = {
      source,
      gainNode,
      stoppedManually: false,
    };
    this.activeVoices.set(voiceId, record);

    source.onended = () => {
      source.disconnect();
      gainNode.disconnect();
      if (record.stoppedManually) return;
      this.activeVoices.delete(voiceId);
      for (const cb of [...this.endedListeners]) {
        cb(voiceId);
      }
    };

    source.start(now);
  }

  private removeUnlockListeners(): void {
    if (!this.unlockTarget || !this.unlockBound) return;
    for (const evt of UNLOCK_EVENTS) {
      this.unlockTarget.removeEventListener(evt, this.unlockBound);
    }
    this.unlockBound = null;
  }
}
