import type { Entity } from "../scene/Entity.js";
import type {
  PlatformApi,
  RaycastHit,
  StorageApi,
} from "../scripting/ScriptContext.js";

export type StorageAdapter = StorageApi;
export type PlatformAdapter = PlatformApi;

export interface AudioBackend {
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

export class NullAudioBackend implements AudioBackend {
  playVoice(): void {}
  stopVoice(): void {}
  setBusGain(): void {}
  setBusMute(): void {}
  onVoiceEnded(): () => void {
    return () => {};
  }
  dispose(): void {}
}

export interface CollisionEvent {
  readonly type: "enter" | "stay" | "exit";
  readonly entityA: string;
  readonly entityB: string;
  readonly isTrigger: boolean;
}

export interface PhysicsAdapter {
  registerEntity(entity: Entity): void;
  unregisterEntity(entityId: string): void;
  syncToPhysics(entity: Entity): void;
  step(dt: number): readonly CollisionEvent[];
  syncFromPhysics(entities: ReadonlyMap<string, Entity>): void;
  overlapBox(x: number, y: number, w: number, h: number, mask?: number): readonly string[];
  overlapCircle(x: number, y: number, radius: number, mask?: number): readonly string[];
  raycast(
    x: number,
    y: number,
    dx: number,
    dy: number,
    maxDist: number,
    mask?: number,
  ): RaycastHit | null;
  dispose(): void;
}

export class NullPhysicsAdapter implements PhysicsAdapter {
  registerEntity(): void {}
  unregisterEntity(): void {}
  syncToPhysics(): void {}
  step(): readonly CollisionEvent[] {
    return [];
  }
  syncFromPhysics(): void {}
  overlapBox(): readonly string[] {
    return [];
  }
  overlapCircle(): readonly string[] {
    return [];
  }
  raycast(): RaycastHit | null {
    return null;
  }
  dispose(): void {}
}

export class MemoryStorageAdapter implements StorageAdapter {
  private readonly store = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  async remove(key: string): Promise<void> {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

export class HeadlessPlatformAdapter implements PlatformAdapter {
  readonly kind = "headless" as const;
  fullscreen = false;
  quitRequested = false;

  setFullscreen(enabled: boolean): void {
    this.fullscreen = enabled;
  }

  requestQuit(): void {
    this.quitRequested = true;
  }
}
