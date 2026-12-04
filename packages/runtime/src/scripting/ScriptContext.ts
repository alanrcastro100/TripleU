import type { EventHandler, Unsubscribe } from "../core/EventBus.js";
import type { TimerHandle } from "../core/TimerManager.js";
import type { InputApi } from "../input/InputManager.js";
import type { Entity } from "../scene/Entity.js";
import type { Node } from "../scene/Node.js";
import type { Scene } from "../scene/Scene.js";
import type { SoundTransitionMode } from "../scene/Sound.js";
import type { SerializedNode } from "../serialization/serializers.js";

export interface EventApi {
  emit<T = unknown>(event: string, payload?: T): void;
  on<T = unknown>(event: string, handler: EventHandler<T>): Unsubscribe;
  once<T = unknown>(event: string, handler: EventHandler<T>): Unsubscribe;
  off<T = unknown>(event: string, handler: EventHandler<T>): void;
}

export interface TimerApi {
  afterTicks(delayTicks: number, callback: () => void): TimerHandle;
  everyTicks(intervalTicks: number, callback: () => void): TimerHandle;
  cancel(handle: TimerHandle): void;
}

export interface AudioPlayOptions {
  bus?: string;
  volume?: number;
  loop?: boolean;
  fadeInMs?: number;
}

export interface AudioApi {
  play(assetId: string, opts?: AudioPlayOptions): string | null;
  stop(voiceId: string, fadeOutMs?: number): void;
  transition(
    soundId: string,
    state: string,
    opts?: { fadeMs?: number; mode?: SoundTransitionMode },
  ): void;
  setBusVolume(busIdOrName: string, volume: number): void;
  setBusMute(busIdOrName: string, mute: boolean): void;
}

export interface InstantiateSceneOptions {
  readonly parent?: Node;
  readonly id?: string;
  readonly name?: string;
  readonly overrides?: Readonly<Record<string, Partial<SerializedNode>>>;
}

export interface SceneApi {
  readonly current: Scene;
  findById(id: string): Node | null;
  findByName(name: string): Node | null;
  spawn<T extends Node>(factory: (id: string) => T, parent?: Node): T;
  instantiate(sceneId: string, options?: InstantiateSceneOptions): Entity;
  destroy(node: Node): void;
  loadScene(sceneId: string): void;
}

export interface RaycastHit {
  readonly entityId: string;
  readonly x: number;
  readonly y: number;
  readonly distance: number;
}

export interface PhysicsApi {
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
}

export interface StorageApi {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface PlatformApi {
  readonly kind: "web" | "desktop" | "mobile" | "headless";
  setFullscreen(enabled: boolean): void;
  requestQuit(): void;
}

export interface ScriptContext {
  readonly tick: number;
  readonly time: number;
  readonly dt: number;
  readonly rng: () => number;
  readonly input: InputApi;
  readonly audio: AudioApi;
  readonly scenes: SceneApi;
  readonly events: EventApi;
  readonly timers: TimerApi;
  readonly physics: PhysicsApi;
  readonly storage: StorageApi;
  readonly platform: PlatformApi;
  readonly log: (...args: unknown[]) => void;
}
