import type { EventBus, EventHandler, Unsubscribe } from "../core/EventBus.js";
import { createPrng, hash32 } from "../core/prng.js";
import type { TimerManager } from "../core/TimerManager.js";
import type { InputApi } from "../input/InputManager.js";
import type { Node } from "../scene/Node.js";
import type { Scene } from "../scene/Scene.js";
import type { JsonValue, Script, ScriptConstructor } from "./Script.js";
import type {
  AudioApi,
  EventApi,
  PhysicsApi,
  PlatformApi,
  SceneApi,
  ScriptContext,
  StorageApi,
  TimerApi,
} from "./ScriptContext.js";

const FORBIDDEN_PROP_KEYS = new Set(["node", "__proto__", "constructor", "prototype"]);

export class MissingScriptError extends Error {
  readonly scriptId: string;

  constructor(scriptId: string) {
    super(`Script "${scriptId}" is not registered in ScriptHost`);
    this.name = "MissingScriptError";
    this.scriptId = scriptId;
  }
}

export interface ScriptHostDeps {
  readonly projectSeed: number;
  readonly eventBus: EventBus;
  readonly timerManager: TimerManager;
  readonly inputApi: InputApi;
  readonly audioApi: AudioApi;
  readonly sceneApi: SceneApi;
  readonly physicsApi: PhysicsApi;
  readonly storageApi: StorageApi;
  readonly platformApi: PlatformApi;
  readonly logger?: (...args: unknown[]) => void;
}

export class ScriptHost {
  private readonly deps: ScriptHostDeps;
  private readonly registry = new Map<string, ScriptConstructor>();
  private readonly nodeContexts = new Map<string, ScriptContext>();
  private readonly pendingAttach: Array<{ node: Node; script: Script }> = [];
  private readonly attachedScripts = new WeakSet<Script>();
  private readonly clockState = { tick: 0, dt: 1 / 60, time: 0 };

  constructor(deps: ScriptHostDeps) {
    this.deps = deps;
  }

  register(scriptId: string, ctor: ScriptConstructor): void {
    this.registry.set(scriptId, ctor);
  }

  has(scriptId: string): boolean {
    return this.registry.has(scriptId);
  }

  attachScript(
    node: Node,
    scriptId: string,
    props?: Record<string, JsonValue>,
  ): Script {
    const Ctor = this.registry.get(scriptId);
    if (!Ctor) {
      throw new MissingScriptError(scriptId);
    }

    const instance = new Ctor();

    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (FORBIDDEN_PROP_KEYS.has(key)) {
          throw new Error(`Forbidden script prop key: ${key}`);
        }
        (instance as unknown as Record<string, unknown>)[key] = value;
      }
    }

    Object.defineProperty(instance, "node", {
      value: node,
      writable: false,
      enumerable: true,
      configurable: false,
    });

    node.addScript(instance);
    this.pendingAttach.push({ node, script: instance });
    return instance;
  }

  setClock(tick: number, dt: number, time: number): void {
    this.clockState.tick = tick;
    this.clockState.dt = dt;
    this.clockState.time = time;
  }

  flushPendingAttach(): void {
    if (this.pendingAttach.length === 0) return;

    const batch = this.pendingAttach.splice(0, this.pendingAttach.length);
    for (const { node, script } of batch) {
      if (node.pendingDestroy) continue;
      const ctx = this.getOrCreateContext(node.id);
      this.attachedScripts.add(script);
      script.onAttach?.(ctx);
      if (!node.pendingDestroy) {
        script.onReady?.(ctx);
      }
    }
  }

  tickScene(scene: Scene, dt: number): void {
    scene.traversePreOrder((node) => {
      if (node.scripts.length === 0) return;
      const ctx = this.getOrCreateContext(node.id);
      for (const script of node.scripts) {
        if (node.pendingDestroy) break;
        if (!this.attachedScripts.has(script)) continue;
        script.onTick?.(dt, ctx);
      }
    });
  }

  detachSubtree(root: Node): void {
    // Bottom-up: children before parent
    for (const child of root.children) {
      this.detachSubtree(child);
    }

    const ctx = this.nodeContexts.get(root.id);
    if (ctx) {
      for (let i = root.scripts.length - 1; i >= 0; i--) {
        const script = root.scripts[i];
        if (script && this.attachedScripts.has(script)) {
          script.onDetach?.(ctx);
          this.attachedScripts.delete(script);
        }
      }
    }

    this.deps.eventBus.removeByOwner(root.id);
    this.deps.timerManager.cancelByOwner(root.id);
    this.nodeContexts.delete(root.id);
  }

  clear(): void {
    this.nodeContexts.clear();
    this.pendingAttach.length = 0;
  }

  private getOrCreateContext(nodeId: string): ScriptContext {
    const existing = this.nodeContexts.get(nodeId);
    if (existing) return existing;

    const rng = createPrng(hash32(this.deps.projectSeed, nodeId));
    const clockState = this.clockState;
    const { eventBus, timerManager } = this.deps;

    const events: EventApi = {
      emit: (event, payload) => eventBus.emit(event, payload),
      on: <T = unknown>(event: string, handler: EventHandler<T>): Unsubscribe =>
        eventBus.on(event, handler, nodeId),
      once: <T = unknown>(event: string, handler: EventHandler<T>): Unsubscribe =>
        eventBus.once(event, handler, nodeId),
      off: (event, handler) => eventBus.off(event, handler),
    };

    const timers: TimerApi = {
      afterTicks: (delayTicks, cb) => timerManager.afterTicks(delayTicks, cb, nodeId),
      everyTicks: (intervalTicks, cb) =>
        timerManager.everyTicks(intervalTicks, cb, nodeId),
      cancel: (handle) => timerManager.cancel(handle),
    };

    const ctx: ScriptContext = {
      get tick() { return clockState.tick; },
      get time() { return clockState.time; },
      get dt() { return clockState.dt; },
      rng,
      input: this.deps.inputApi,
      audio: this.deps.audioApi,
      scenes: this.deps.sceneApi,
      events,
      timers,
      physics: this.deps.physicsApi,
      storage: this.deps.storageApi,
      platform: this.deps.platformApi,
      log: this.deps.logger ?? (() => {}),
    };

    this.nodeContexts.set(nodeId, ctx);
    return ctx;
  }
}
