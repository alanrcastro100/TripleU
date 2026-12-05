import {
  Engine,
  Script,
  SimplePhysicsAdapter,
  parseProjectManifest,
  parseSceneDocument,
  type CollisionEvent,
  type Entity,
  type PhysicsAdapter,
  type ScriptContext,
} from "@tripleu/runtime";
import { describe, expect, it } from "vitest";
import { RapierPhysicsAdapter } from "./RapierPhysicsAdapter.js";

const SCENE_ID = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";
const SCRIPT_MOVER = "e3c7d2a4-0d5f-4e33-b04c-333333333301";

function makeManifest(adapter: "simple" | "rapier") {
  return parseProjectManifest({
    formatVersion: 1,
    name: "Physics Parity",
    seed: 7,
    entrySceneId: SCENE_ID,
    settings: {
      tickRate: 60,
      maxCatchUpTicks: 5,
      viewport: { width: 800, height: 600, scaleMode: "letterbox", pixelArt: false },
      physics: { adapter },
    },
    assets: {},
    scenes: { [SCENE_ID]: { key: "scenes.main", path: "scenes/main.u3scene.json" } },
    scripts: { [SCRIPT_MOVER]: { key: "scripts.mover", path: "scripts/mover.ts" } },
  });
}

function makeTriggerScene() {
  return parseSceneDocument({
    formatVersion: 1,
    id: SCENE_ID,
    name: "Main",
    root: {
      id: "root",
      type: "Scene",
      children: [
        {
          id: "hero",
          type: "Entity",
          transform: { x: 0, y: 0 },
          collider: {
            shape: "box",
            width: 32,
            height: 32,
            isTrigger: false,
            isStatic: false,
            layer: 1,
            mask: 2,
          },
          scripts: [{ scriptId: SCRIPT_MOVER }],
        },
        {
          id: "zone",
          type: "Entity",
          transform: { x: 40, y: 0 },
          collider: {
            shape: "box",
            width: 32,
            height: 32,
            isTrigger: true,
            isStatic: true,
            layer: 2,
            mask: 1,
          },
        },
      ],
    },
  });
}

describe("RapierPhysicsAdapter", () => {
  it("matches SimplePhysicsAdapter physics:enter / stay / exit event lifecycle with identical scripts", async () => {
    const runWithAdapter = (adapter: PhysicsAdapter, mode: "simple" | "rapier") => {
      const log: string[] = [];

      class Mover extends Script<Entity> {
        override onReady(ctx: ScriptContext): void {
          ctx.events.on<CollisionEvent>("physics:enter", (ev) =>
            log.push(`enter:${ev.entityA}:${ev.entityB}:${ev.isTrigger}`),
          );
          ctx.events.on<CollisionEvent>("physics:stay", (ev) =>
            log.push(`stay:${ev.entityA}:${ev.entityB}:${ev.isTrigger}`),
          );
          ctx.events.on<CollisionEvent>("physics:exit", (ev) =>
            log.push(`exit:${ev.entityA}:${ev.entityB}:${ev.isTrigger}`),
          );
        }

        override onTick(_dt: number, ctx: ScriptContext): void {
          // Tick 0: x=0 (apart)
          // Tick 1: x=30 (overlapping zone at x=40) -> enter
          // Tick 2: x=35 (still overlapping) -> stay
          // Tick 3: x=120 (past zone) -> exit
          if (ctx.tick === 1) this.node.transform.x = 30;
          if (ctx.tick === 2) this.node.transform.x = 35;
          if (ctx.tick === 3) this.node.transform.x = 120;
        }
      }

      const engine = new Engine({
        manifest: makeManifest(mode),
        scenes: { [SCENE_ID]: makeTriggerScene() },
        scripts: { [SCRIPT_MOVER]: Mover },
        physicsAdapter: adapter,
      });

      engine.stepTicks(5);
      engine.dispose();
      return log;
    };

    const simpleLog = runWithAdapter(new SimplePhysicsAdapter(), "simple");
    const rapierAdapter = await RapierPhysicsAdapter.create();
    const rapierLog = runWithAdapter(rapierAdapter, "rapier");

    expect(simpleLog).toEqual([
      "enter:hero:zone:true",
      "stay:hero:zone:true",
      "exit:hero:zone:true",
    ]);
    expect(rapierLog).toEqual(simpleLog);
  });

  it("supports solid collision resolution, layer/mask filtering, spatial queries, and clean dispose", async () => {
    const adapter = await RapierPhysicsAdapter.create({ gravity: { x: 0, y: 0 } });

    const scene = parseSceneDocument({
      formatVersion: 1,
      id: SCENE_ID,
      name: "Solid",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "a_ball",
            type: "Entity",
            transform: { x: 0, y: 0 },
            collider: {
              shape: "circle",
              radius: 20,
              isTrigger: false,
              isStatic: false,
              layer: 1,
              mask: 2,
            },
          },
          {
            id: "b_wall",
            type: "Entity",
            transform: { x: 100, y: 0 },
            collider: {
              shape: "box",
              width: 40,
              height: 100,
              isTrigger: false,
              isStatic: true,
              layer: 2,
              mask: 1,
            },
          },
          {
            id: "c_ghost",
            type: "Entity",
            transform: { x: 100, y: 0 },
            collider: {
              shape: "box",
              width: 40,
              height: 40,
              isTrigger: false,
              isStatic: true,
              layer: 4,
              mask: 4,
            },
          },
        ],
      },
    });

    const engine = new Engine({
      manifest: makeManifest("rapier"),
      scenes: { [SCENE_ID]: scene },
      physicsAdapter: adapter,
    });

    // Step once to build Rapier query pipeline
    engine.stepTicks(1);

    // Spatial queries respect mask filtering
    expect(adapter.overlapBox(80, -20, 40, 40, 0b10)).toEqual(["b_wall"]);
    expect(adapter.overlapBox(80, -20, 40, 40, 0b110)).toEqual(["b_wall", "c_ghost"]);
    expect(adapter.overlapCircle(0, 0, 25, 0b1)).toEqual(["a_ball"]);

    const hit = adapter.raycast(0, 0, 1, 0, 200, 0b10);
    expect(hit).not.toBeNull();
    expect(hit?.entityId).toBe("b_wall");
    expect(hit!.distance).toBeCloseTo(80, 1);

    // Shoot ball into wall via velocity -> should stop at wall (x <= 61)
    adapter.setLinearVelocity("a_ball", 300, 0);
    engine.stepTicks(30);
    const ball = engine.currentScene.findById("a_ball") as Entity;
    expect(ball.transform.x).toBeLessThanOrEqual(62);

    engine.dispose();
    expect(() => adapter.overlapBox(0, 0, 10, 10)).toThrow("disposed");
  });
});
