import { EventBus, type Unsubscribe } from "./core/EventBus.js";
import { TickRateManager, type TickStepInfo } from "./core/TickRateManager.js";
import { TimerManager } from "./core/TimerManager.js";
import {
  InputManager,
  type CameraProjection,
  type InputFrame,
} from "./input/InputManager.js";
import {
  HeadlessPlatformAdapter,
  MemoryStorageAdapter,
  NullAudioBackend,
  NullPhysicsAdapter,
  type AudioBackend,
  type PhysicsAdapter,
  type PlatformAdapter,
  type StorageAdapter,
} from "./platform/adapters.js";
import { SnapshotBuilder, type RenderSnapshot } from "./render/SnapshotBuilder.js";
import { Entity } from "./scene/Entity.js";
import type { Node } from "./scene/Node.js";
import { Scene } from "./scene/Scene.js";
import type { ScriptConstructor } from "./scripting/Script.js";
import type { AudioApi, PhysicsApi, SceneApi } from "./scripting/ScriptContext.js";
import { ScriptHost } from "./scripting/ScriptHost.js";
import { MissingAssetError } from "./serialization/errors.js";
import {
  buildSceneFromDocument,
  type ProjectManifest,
  type SceneDocument,
} from "./serialization/serializers.js";

export interface EngineOptions {
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  readonly scripts?: Readonly<Record<string, ScriptConstructor>>;
  readonly audioBackend?: AudioBackend;
  readonly physicsAdapter?: PhysicsAdapter;
  readonly storageAdapter?: StorageAdapter;
  readonly platformAdapter?: PlatformAdapter;
  readonly logger?: (...args: unknown[]) => void;
}

export class Engine {
  readonly clock: TickRateManager;
  readonly events: EventBus;
  readonly timers: TimerManager;
  readonly input: InputManager;
  readonly scriptHost: ScriptHost;

  private readonly manifest: ProjectManifest;
  private readonly sceneDocs: Readonly<Record<string, SceneDocument>>;
  private readonly snapshotBuilder: SnapshotBuilder;
  private readonly audioBackend: AudioBackend;
  private readonly physicsAdapter: PhysicsAdapter;
  private readonly storageAdapter: StorageAdapter;
  private readonly platformAdapter: PlatformAdapter;

  private _currentScene: Scene = new Scene("empty", "Empty");
  private _lastSnapshot: RenderSnapshot | null = null;
  private readonly snapshotListeners = new Set<(snapshot: RenderSnapshot) => void>();
  private readonly pendingDestroys: Node[] = [];
  private nextDynamicId = 1;
  private activeSceneId: string;

  constructor(options: EngineOptions) {
    this.manifest = options.manifest;
    this.sceneDocs = options.scenes;
    this.activeSceneId = options.manifest.entrySceneId;

    this.clock = new TickRateManager({
      tickRate: options.manifest.settings.tickRate,
      maxCatchUpTicks: options.manifest.settings.maxCatchUpTicks,
    });
    this.events = new EventBus();
    this.timers = new TimerManager();
    this.input = new InputManager();
    this.snapshotBuilder = new SnapshotBuilder(options.manifest.settings.viewport);

    this.audioBackend = options.audioBackend ?? new NullAudioBackend();
    this.physicsAdapter = options.physicsAdapter ?? new NullPhysicsAdapter();
    this.storageAdapter = options.storageAdapter ?? new MemoryStorageAdapter();
    this.platformAdapter = options.platformAdapter ?? new HeadlessPlatformAdapter();

    const audioApi: AudioApi = {
      play: () => null,
      stop: () => {},
      transition: () => {},
      setBusVolume: (busId, volume) => this.audioBackend.setBusGain(busId, volume),
      setBusMute: (busId, mute) => this.audioBackend.setBusMute(busId, mute),
    };

    const physicsApi: PhysicsApi = {
      overlapBox: (x, y, w, h, mask) => this.physicsAdapter.overlapBox(x, y, w, h, mask),
      overlapCircle: (x, y, r, mask) => this.physicsAdapter.overlapCircle(x, y, r, mask),
      raycast: (x, y, dx, dy, maxDist, mask) =>
        this.physicsAdapter.raycast(x, y, dx, dy, maxDist, mask),
    };

    const getCurrentScene = (): Scene => this._currentScene;
    const sceneApi: SceneApi = {
      get current() {
        return getCurrentScene();
      },
      findById: (id) => this._currentScene.findById(id),
      findByName: (name) => this._currentScene.findByName(name),
      spawn: <T extends Node>(factory: (id: string) => T, parent?: Node): T => {
        const id = `dyn_${this.nextDynamicId++}`;
        const node = factory(id);
        (parent ?? this._currentScene).addChild(node);
        if (node instanceof Entity) {
          this.physicsAdapter.registerEntity(node);
        }
        return node;
      },
      destroy: (node: Node): void => {
        if (!node.pendingDestroy) {
          node._markPendingDestroy();
          this.pendingDestroys.push(node);
        }
      },
      loadScene: (sceneId: string): void => {
        this.loadScene(sceneId);
      },
    };

    this.scriptHost = new ScriptHost({
      projectSeed: options.manifest.seed,
      eventBus: this.events,
      timerManager: this.timers,
      inputApi: this.input,
      audioApi,
      sceneApi,
      physicsApi,
      storageApi: this.storageAdapter,
      platformApi: this.platformAdapter,
      ...(options.logger ? { logger: options.logger } : {}),
    });

    if (options.scripts) {
      for (const [scriptId, ctor] of Object.entries(options.scripts)) {
        this.scriptHost.register(scriptId, ctor);
      }
    }

    this.loadScene(options.manifest.entrySceneId);
  }

  get currentScene(): Scene {
    return this._currentScene;
  }

  get lastSnapshot(): RenderSnapshot | null {
    return this._lastSnapshot;
  }

  loadScene(sceneId: string): void {
    const doc = this.sceneDocs[sceneId];
    if (!doc) {
      throw new MissingAssetError(sceneId, "scene not registered in Engine");
    }

    // Detach previous scene cleanly
    this.scriptHost.detachSubtree(this._currentScene);
    this.scriptHost.clear();
    this.events.clear();
    this.timers.clear();
    this.pendingDestroys.length = 0;
    this.nextDynamicId = 1;
    this.activeSceneId = sceneId;

    this._currentScene = buildSceneFromDocument(doc, {
      manifest: this.manifest,
      scriptHost: this.scriptHost,
    });

    this._currentScene.traversePreOrder((node) => {
      if (node instanceof Entity) {
        this.physicsAdapter.registerEntity(node);
      }
    }, true);
  }

  onSnapshot(listener: (snapshot: RenderSnapshot) => void): Unsubscribe {
    this.snapshotListeners.add(listener);
    return () => {
      this.snapshotListeners.delete(listener);
    };
  }

  advance(frameDeltaSec: number): number {
    return this.clock.advance(frameDeltaSec, (info) => this.executeTick(info));
  }

  stepTicks(count: number): readonly RenderSnapshot[] {
    const snapshots: RenderSnapshot[] = [];
    this.clock.stepTicks(count, (info) => {
      this.executeTick(info);
      if (this._lastSnapshot) {
        snapshots.push(this._lastSnapshot);
      }
    });
    return snapshots;
  }

  runReplay(frames: readonly InputFrame[], tickCount: number): readonly RenderSnapshot[] {
    this.clock.reset();
    this.input.reset();
    this.input.loadReplay(frames);
    this.loadScene(this.activeSceneId);
    const snapshots = this.stepTicks(tickCount);
    this.input.clearReplay();
    return snapshots;
  }

  dispose(): void {
    this.scriptHost.detachSubtree(this._currentScene);
    this.scriptHost.clear();
    this.events.clear();
    this.timers.clear();
    this.snapshotListeners.clear();
    this.audioBackend.dispose();
    this.physicsAdapter.dispose();
  }

  private executeTick(info: TickStepInfo): void {
    // Phase 1: Input Latch
    this.input.latch(info.tick, this.resolveCameraProjection());

    // Phase 2: Spawn Flush (onAttach -> onReady)
    this.scriptHost.setClock(info.tick, info.dt, info.time);
    this.scriptHost.flushPendingAttach();

    // Phase 3: Timer Dispatch
    this.timers.tick(info.tick);

    // Phase 4: Node Tick (pre-order DFS)
    this.scriptHost.tickScene(this._currentScene, info.dt);

    // Phase 5: Physics Step
    const collisions = this.physicsAdapter.step(info.dt);
    for (const ev of collisions) {
      this.events.emit(`physics:${ev.type}`, ev);
    }

    // Phase 6: Animation Step (hook for v0.5 AnimationSystem)

    // Phase 7: Destroy Flush
    if (this.pendingDestroys.length > 0) {
      const batch = this.pendingDestroys.splice(0, this.pendingDestroys.length);
      for (const node of batch) {
        this.scriptHost.detachSubtree(node);
        node.traversePreOrder((n) => {
          if (n instanceof Entity) {
            this.physicsAdapter.unregisterEntity(n.id);
          }
        }, true);
        node.parent?.removeChild(node);
      }
    }

    // Phase 8: Snapshot Emission
    const snapshot = this.snapshotBuilder.build(this._currentScene, info.tick);
    this._lastSnapshot = snapshot;
    for (const listener of this.snapshotListeners) {
      listener(snapshot);
    }
  }

  private resolveCameraProjection(): CameraProjection {
    const vp = this.snapshotBuilder.getViewport();
    const cam = this._currentScene.getActiveCamera();
    if (cam) {
      const w = cam.getWorldTransform();
      return {
        x: w.x,
        y: w.y,
        zoom: cam.zoom,
        rotation: w.rotation,
        viewportWidth: vp.width,
        viewportHeight: vp.height,
      };
    }
    return {
      x: vp.width / 2,
      y: vp.height / 2,
      zoom: 1,
      rotation: 0,
      viewportWidth: vp.width,
      viewportHeight: vp.height,
    };
  }
}
