import { describe, expect, it } from "vitest";
import { Engine } from "./Engine.js";
import type { InputFrame } from "./input/InputManager.js";
import type { RenderSnapshot } from "./render/SnapshotBuilder.js";
import type { EntitySprite } from "./scene/EntitySprite.js";
import { Script } from "./scripting/Script.js";
import type { ScriptContext } from "./scripting/ScriptContext.js";
import {
  parseProjectManifest,
  parseSceneDocument,
  type ProjectManifest,
  type SceneDocument,
} from "./serialization/serializers.js";

const TEX_PLAYER = "3f0c4d2e-1111-4a2b-8c3d-000000000001";
const SCENE_MAIN = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";
const SCRIPT_PLAYER = "e3c7d2a4-0d5f-4e33-b04c-333333333333";

function makeFixtures(): { manifest: ProjectManifest; sceneDoc: SceneDocument } {
  const manifest = parseProjectManifest({
    formatVersion: 1,
    name: "Test Game",
    seed: 1712345678,
    entrySceneId: SCENE_MAIN,
    settings: {
      tickRate: 60,
      maxCatchUpTicks: 5,
      viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
      physics: { adapter: "none" },
    },
    assets: {
      [TEX_PLAYER]: { key: "textures.player", type: "texture", path: "art/player.png" },
    },
    scenes: {
      [SCENE_MAIN]: { key: "scenes.main", path: "scenes/main.u3scene.json" },
    },
    scripts: {
      [SCRIPT_PLAYER]: { key: "scripts.player", path: "scripts/player.ts" },
    },
  });

  const sceneDoc = parseSceneDocument({
    formatVersion: 1,
    id: SCENE_MAIN,
    name: "Main",
    root: {
      id: "root",
      type: "Scene",
      children: [
        {
          id: "player",
          type: "EntitySprite",
          assetId: TEX_PLAYER,
          transform: { x: 0, y: 100 },
          scripts: [{ scriptId: SCRIPT_PLAYER, props: { speed: 120 } }],
        },
      ],
    },
  });

  return { manifest, sceneDoc };
}

class PlayerMover extends Script<EntitySprite> {
  speed = 60;

  override onReady(ctx: ScriptContext): void {
    ctx.input.bind("right", ["KeyD", "ArrowRight"]);
  }

  override onTick(dt: number, ctx: ScriptContext): void {
    const move = ctx.input.pressed("right") ? 1 : 0;
    const jitter = ctx.rng() * 0.5;
    this.node.transform.x += move * this.speed * dt + jitter;
  }
}

describe("Engine (v0.1 Exit Criteria)", () => {
  it("EC-1: moves a scripted entity at fixed dt in headless Node", () => {
    const { manifest, sceneDoc } = makeFixtures();
    const engine = new Engine({
      manifest,
      scenes: { [SCENE_MAIN]: sceneDoc },
      scripts: { [SCRIPT_PLAYER]: PlayerMover },
    });

    engine.input.pushKeyDown("KeyD");
    const snaps = engine.stepTicks(60);
    expect(snaps).toHaveLength(60);

    const lastPlayer = snaps[59]?.items[0];
    expect(lastPlayer?.entityId).toBe("player");
    // 120 px/sec * 1.0s = 120 + deterministic rng jitter > 120
    expect(lastPlayer?.x).toBeGreaterThan(120);
    engine.dispose();
  });

  it("EC-2: replay produces byte-identical RenderSnapshot JSON streams", () => {
    const { manifest, sceneDoc } = makeFixtures();
    const frames: InputFrame[] = Array.from({ length: 30 }, (_, tick) => ({
      tick,
      keysDown: tick >= 5 && tick < 20 ? ["KeyD"] : [],
      pointers: [],
      axes: {},
    }));

    const engineA = new Engine({
      manifest,
      scenes: { [SCENE_MAIN]: sceneDoc },
      scripts: { [SCRIPT_PLAYER]: PlayerMover },
    });
    const engineB = new Engine({
      manifest,
      scenes: { [SCENE_MAIN]: sceneDoc },
      scripts: { [SCRIPT_PLAYER]: PlayerMover },
    });

    const snapsA = engineA.runReplay(frames, 30);
    const snapsB = engineB.runReplay(frames, 30);

    expect(JSON.stringify(snapsA)).toBe(JSON.stringify(snapsB));
    engineA.dispose();
    engineB.dispose();
  });

  it("EC-3: produces identical RenderSnapshot sequences at 30, 60, and 144 render FPS", () => {
    const { manifest, sceneDoc } = makeFixtures();

    const runAtFps = (fps: number): string => {
      const engine = new Engine({
        manifest,
        scenes: { [SCENE_MAIN]: sceneDoc },
        scripts: { [SCRIPT_PLAYER]: PlayerMover },
      });
      const collected: RenderSnapshot[] = [];
      engine.onSnapshot((s) => collected.push(s));
      engine.input.pushKeyDown("KeyD");

      for (let i = 0; i < fps; i++) {
        engine.advance(1 / fps);
      }
      engine.dispose();
      return JSON.stringify(collected);
    };

    const s30 = runAtFps(30);
    const s60 = runAtFps(60);
    const s144 = runAtFps(144);

    expect(s30).toBe(s60);
    expect(s60).toBe(s144);
  });

  it("defers node destruction to Phase 7 and cleans up owned timers/events", () => {
    const { manifest, sceneDoc } = makeFixtures();
    const trace: string[] = [];

    class SelfDestruct extends Script<EntitySprite> {
      override onReady(ctx: ScriptContext): void {
        ctx.timers.afterTicks(1, () => {
          trace.push("timer-destroy");
          ctx.scenes.destroy(this.node);
        });
      }
      override onTick(): void {
        trace.push("tick");
      }
      override onDetach(): void {
        trace.push("detach");
      }
    }

    const engine = new Engine({
      manifest,
      scenes: { [SCENE_MAIN]: sceneDoc },
      scripts: { [SCRIPT_PLAYER]: SelfDestruct },
    });

    const snaps = engine.stepTicks(3);
    // Tick 0: ready + tick (alive)
    // Tick 1: timer fires destroy -> skipped in onTick -> detached in Phase 7 -> absent in snap[1]
    // Tick 2: absent
    expect(trace).toEqual(["tick", "timer-destroy", "detach"]);
    expect(snaps[0]?.items).toHaveLength(1);
    expect(snaps[1]?.items).toHaveLength(0);
    expect(snaps[2]?.items).toHaveLength(0);
    engine.dispose();
  });
});
