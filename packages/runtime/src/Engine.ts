import { AnimationSystem } from "./animation/AnimationSystem.js";
import { AudioManager } from "./audio/AudioManager.js";
import { EventBus, type Unsubscribe } from "./core/EventBus.js";
import { TickRateManager, type TickStepInfo } from "./core/TickRateManager.js";
import { TimerManager } from "./core/TimerManager.js";
import {
  InputManager,
  type CameraProjection,
  type InputFrame,
} from "./input/InputManager.js";
import { SimplePhysicsAdapter } from "./physics/SimplePhysicsAdapter.js";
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
import { SoundBasic, SoundComplex } from "./scene/Sound.js";
import type { ScriptConstructor } from "./scripting/Script.js";
import type { PhysicsApi, SceneApi } from "./scripting/ScriptContext.js";
import { ScriptHost } from "./scripting/ScriptHost.js";
import { MissingAssetError } from "./serialization/errors.js";
import {
  buildSceneFromDocument,
  buildSceneInstanceRoot,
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
  readonly audio: AudioManager;
  readonly animation: AnimationSystem;
  readonly scriptHost: ScriptHost;

  private readonly manifest: ProjectManifest;
  private readonly sceneDocs: Readonly<Record<string, SceneDocument>>;
  private readonly snapshotBuilder: SnapshotBuilder;
  private readonly physicsAdapter: PhysicsAdapter;
  private readonly storageAdapter: StorageAdapter;
  private readonly platformAdapter: PlatformAdapter;

  private _currentScene: Scene = new Scene("empty", "Empty");
  private _lastSnapshot: RenderSnapshot | null = null;
  private readonly snapshotListeners = new Set<(snapshot: RenderSnapshot) => void>();
  private readonly pendingDestroys: Node[] = [];
  private readonly autoplayVoiceIds: string[] = [];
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
    this.animation = new AnimationSystem(this.events);
    this.snapshotBuilder = new SnapshotBuilder(options.manifest.settings.viewport);

    const audioBackend = options.audioBackend ?? new NullAudioBackend();
    this.audio = new AudioManager({
      backend: audioBackend,
      ...(options.manifest.settings.audio?.buses
        ? { buses: options.manifest.settings.audio.buses }
        : {}),
      events: this.events,
      manifest: options.manifest,
    });

    this.physicsAdapter =
      options.physicsAdapter ??
      (options.manifest.settings.physics.adapter === "simple"
        ? new SimplePhysicsAdapter()
        : new NullPhysicsAdapter());
    this.storageAdapter = options.storageAdapter ?? new MemoryStorageAdapter();
    this.platformAdapter = options.platformAdapter ?? new HeadlessPlatformAdapter();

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
      instantiate: (sceneId, opts): Entity => {
        const doc = this.sceneDocs[sceneId];
        if (!doc) {
          throw new MissingAssetError(sceneId, "scene not registered in Engine");
        }
        const id = opts?.id ?? `dyn_${this.nextDynamicId++}`;
        const root = buildSceneInstanceRoot(
          doc,
          id,
          {
            manifest: this.manifest,
            scriptHost: this.scriptHost,
            resolveScene: (sid) => this.sceneDocs[sid],
          },
          {
            ...(opts?.name !== undefined ? { name: opts.name } : {}),
            ...(opts?.overrides !== undefined ? { overrides: opts.overrides } : {}),
          },
        );
        (opts?.parent ?? this._currentScene).addChild(root);
        this.registerSubtreeRuntimeHooks(root);
        return root;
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
      audioApi: this.audio,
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
    for (const voiceId of this.autoplayVoiceIds.splice(0, this.autoplayVoiceIds.length)) {
      this.audio.stop(voiceId, 0);
    }
    this._currentScene.traversePreOrder((node) => {
      if (node instanceof Entity) {
        this.physicsAdapter.unregisterEntity(node.id);
      } else if (node instanceof SoundComplex) {
        this.audio.unregisterSoundComplex(node.id, 0);
      }
    }, true);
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
      resolveScene: (sid) => this.sceneDocs[sid],
    });

    this.registerSubtreeRuntimeHooks(this._currentScene);
  }

  private registerSubtreeRuntimeHooks(subtreeRoot: Node): void {
    subtreeRoot.traversePreOrder((node) => {
      if (node instanceof Entity) {
        this.physicsAdapter.registerEntity(node);
      } else if (node instanceof SoundBasic && node.autoplay && node.enabled) {
        const voiceId = this.audio.play(node.assetId, {
          bus: node.busId,
          volume: node.volume,
          loop: node.loop,
        });
        if (voiceId !== null) {
          this.autoplayVoiceIds.push(voiceId);
        }
      } else if (node instanceof SoundComplex) {
        this.audio.registerSoundComplex(node);
        if (node.autoplay && node.enabled && node.initialState) {
          this.audio.startSoundComplex(node.id);
        }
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
    for (const voiceId of this.autoplayVoiceIds.splice(0, this.autoplayVoiceIds.length)) {
      this.audio.stop(voiceId, 0);
    }
    this.scriptHost.detachSubtree(this._currentScene);
    this.scriptHost.clear();
    this.events.clear();
    this.timers.clear();
    this.snapshotListeners.clear();
    this.audio.dispose();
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
    const entityMap = new Map<string, Entity>();
    this._currentScene.traversePreOrder((node) => {
      if (node instanceof Entity) {
        entityMap.set(node.id, node);
        this.physicsAdapter.syncToPhysics(node);
      }
    }, true);
    const collisions = this.physicsAdapter.step(info.dt);
    this.physicsAdapter.syncFromPhysics(entityMap);
    for (const ev of collisions) {
      this.events.emit(`physics:${ev.type}`, ev);
    }

    // Phase 6: Animation Step
    this.animation.step(this._currentScene, info.dt, info.tick);

    // Phase 7: Destroy Flush
    if (this.pendingDestroys.length > 0) {
      const batch = this.pendingDestroys.splice(0, this.pendingDestroys.length);
      for (const node of batch) {
        this.scriptHost.detachSubtree(node);
        node.traversePreOrder((n) => {
          if (n instanceof Entity) {
            this.physicsAdapter.unregisterEntity(n.id);
          } else if (n instanceof SoundComplex) {
            this.audio.unregisterSoundComplex(n.id, 0);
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
