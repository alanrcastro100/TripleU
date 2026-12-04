import { describe, expect, it } from "vitest";
import { EventBus } from "../core/EventBus.js";
import { TimerManager } from "../core/TimerManager.js";
import { InputManager } from "../input/InputManager.js";
import { Entity } from "../scene/Entity.js";
import { Scene } from "../scene/Scene.js";
import { Script } from "./Script.js";
import type { ScriptContext } from "./ScriptContext.js";
import { MissingScriptError, ScriptHost } from "./ScriptHost.js";

function makeHost(seed = 12345) {
  const eventBus = new EventBus();
  const timerManager = new TimerManager();
  const inputApi = new InputManager();
  const scene = new Scene("root");

  const host = new ScriptHost({
    projectSeed: seed,
    eventBus,
    timerManager,
    inputApi,
    audioApi: {
      play: () => null,
      stop: () => {},
      transition: () => {},
      setBusVolume: () => {},
      setBusMute: () => {},
    },
    sceneApi: {
      current: scene,
      findById: (id) => scene.findById(id),
      findByName: (name) => scene.findByName(name),
      spawn: (factory, parent) => {
        const n = factory("dyn_1");
        (parent ?? scene).addChild(n);
        return n;
      },
      instantiate: () => new Entity("dyn_inst"),
      destroy: (n) => n._markPendingDestroy(),
      loadScene: () => {},
    },
    physicsApi: {
      overlapBox: () => [],
      overlapCircle: () => [],
      raycast: () => null,
    },
    storageApi: {
      get: async () => null,
      set: async () => {},
      remove: async () => {},
    },
    platformApi: {
      kind: "headless",
      setFullscreen: () => {},
      requestQuit: () => {},
    },
  });

  return { host, eventBus, timerManager, scene };
}

describe("ScriptHost", () => {
  it("hydrates props and invokes onAttach -> onReady -> onTick -> onDetach in order", () => {
    const { host, eventBus, timerManager, scene } = makeHost();
    const trace: string[] = [];

    class Mover extends Script<Entity> {
      speed = 10;
      override onAttach(): void {
        trace.push(`attach:${this.speed}`);
      }
      override onReady(ctx: ScriptContext): void {
        trace.push("ready");
        ctx.events.on("ping", () => trace.push("event:ping"));
        ctx.timers.afterTicks(2, () => trace.push("timer:2"));
      }
      override onTick(dt: number): void {
        this.node.transform.x += this.speed * dt;
        trace.push(`tick:${this.node.transform.x}`);
      }
      override onDetach(): void {
        trace.push("detach");
      }
    }

    const e = new Entity("hero");
    scene.addChild(e);

    host.register("scripts.mover", Mover);
    host.attachScript(e, "scripts.mover", { speed: 60 });

    host.flushPendingAttach();
    host.setClock(0, 1 / 60, 0);
    host.tickScene(scene, 1 / 60);
    eventBus.emit("ping");

    // Detach should call onDetach and auto-clean events + timers
    host.detachSubtree(e);
    eventBus.emit("ping");
    timerManager.tick(2);

    expect(trace).toEqual(["attach:60", "ready", "tick:1", "event:ping", "detach"]);
  });

  it("throws MissingScriptError and rejects forbidden prop keys", () => {
    const { host } = makeHost();
    const e = new Entity("e");

    expect(() => host.attachScript(e, "unknown")).toThrow(MissingScriptError);

    class Empty extends Script {}
    host.register("empty", Empty);
    expect(() => host.attachScript(e, "empty", { node: "bad" })).toThrow();
    expect(() => host.attachScript(e, "empty", { constructor: "bad" })).toThrow();
  });

  it("provides deterministic per-node ctx.rng stream", () => {
    const { host: h1, scene: s1 } = makeHost(999);
    const { host: h2, scene: s2 } = makeHost(999);

    const out1: number[] = [];
    const out2: number[] = [];

    class Roller1 extends Script {
      override onTick(_dt: number, ctx: ScriptContext): void {
        out1.push(ctx.rng(), ctx.rng());
      }
    }
    class Roller2 extends Script {
      override onTick(_dt: number, ctx: ScriptContext): void {
        out2.push(ctx.rng(), ctx.rng());
      }
    }

    const e1 = new Entity("dice");
    const e2 = new Entity("dice");
    s1.addChild(e1);
    s2.addChild(e2);

    h1.register("r", Roller1);
    h2.register("r", Roller2);
    h1.attachScript(e1, "r");
    h2.attachScript(e2, "r");
    h1.flushPendingAttach();
    h2.flushPendingAttach();
    h1.tickScene(s1, 1 / 60);
    h2.tickScene(s2, 1 / 60);

    expect(out1).toEqual(out2);
    expect(out1[0]).not.toBe(out1[1]);
  });
});
