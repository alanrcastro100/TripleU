import type { AudioBackend } from "../platform/adapters.js";

export type RecordedAudioCommand =
  | {
      readonly type: "playVoice";
      readonly voiceId: string;
      readonly assetId: string;
      readonly busId: string;
      readonly opts: {
        readonly volume: number;
        readonly loop: boolean;
        readonly fadeInMs?: number;
      };
    }
  | {
      readonly type: "stopVoice";
      readonly voiceId: string;
      readonly fadeOutMs?: number;
    }
  | {
      readonly type: "setBusGain";
      readonly busId: string;
      readonly volume: number;
    }
  | {
      readonly type: "setBusMute";
      readonly busId: string;
      readonly mute: boolean;
    }
  | { readonly type: "dispose" };

export class RecordingAudioBackend implements AudioBackend {
  private readonly commands: RecordedAudioCommand[] = [];
  private readonly endedListeners = new Set<(voiceId: string) => void>();

  getCommands(): readonly RecordedAudioCommand[] {
    return this.commands;
  }

  clear(): void {
    this.commands.length = 0;
  }

  simulateVoiceEnded(voiceId: string): void {
    for (const cb of [...this.endedListeners]) {
      cb(voiceId);
    }
  }

  playVoice(
    voiceId: string,
    assetId: string,
    busId: string,
    opts: { volume: number; loop: boolean; fadeInMs?: number },
  ): void {
    this.commands.push({
      type: "playVoice",
      voiceId,
      assetId,
      busId,
      opts: {
        volume: opts.volume,
        loop: opts.loop,
        ...(opts.fadeInMs !== undefined ? { fadeInMs: opts.fadeInMs } : {}),
      },
    });
  }

  stopVoice(voiceId: string, fadeOutMs?: number): void {
    this.commands.push({
      type: "stopVoice",
      voiceId,
      ...(fadeOutMs !== undefined ? { fadeOutMs } : {}),
    });
  }

  setBusGain(busId: string, volume: number): void {
    this.commands.push({ type: "setBusGain", busId, volume });
  }

  setBusMute(busId: string, mute: boolean): void {
    this.commands.push({ type: "setBusMute", busId, mute });
  }

  onVoiceEnded(cb: (voiceId: string) => void): () => void {
    this.endedListeners.add(cb);
    return () => {
      this.endedListeners.delete(cb);
    };
  }

  dispose(): void {
    this.commands.push({ type: "dispose" });
    this.endedListeners.clear();
  }
}
