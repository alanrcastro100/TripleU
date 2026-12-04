import { describe, expect, it } from "vitest";
import { Engine } from "../Engine.js";
import type { EntitySprite } from "../scene/EntitySprite.js";
import type { EntityTilingSprite } from "../scene/EntityTilingSprite.js";
import { SchemaValidationError } from "../serialization/errors.js";
import {
  parseProjectManifest,
  parseSceneDocument,
  type ProjectManifest,
  type SceneDocument,
} from "../serialization/serializers.js";
import { computeFrameRect, evaluateEasing } from "./AnimationSystem.js";
import type {
  AnimFinishedEventPayload,
  AnimFrameEventPayload,
  TweenFinishedEventPayload,
} from "./types.js";

const TEX_HERO = "3f0c4d2e-1111-4a2b-8c3d-000000000001";
const TEX_BG = "3f0c4d2e-1111-4a2b-8c3d-000000000002";
const SCENE_MAIN = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";

function makeManifest(): ProjectManifest {
  return parseProjectManifest({
    formatVersion: 1,
    name: "Anim Test",
    seed: 101,
    entrySceneId: SCENE_MAIN,
    settings: {
      tickRate: 60,
      maxCatchUpTicks: 5,
      viewport: { width: 800, height: 600, scaleMode: "letterbox", pixelArt: true },
      physics: { adapter: "none" },
    },
    assets: {
      [TEX_HERO]: { key: "textures.hero", type: "texture", path: "art/hero.png" },
      [TEX_BG]: { key: "textures.bg", type: "texture", path: "art/bg.png" },
    },
    scenes: {
      [SCENE_MAIN]: { key: "scenes.main", path: "scenes/main.u3scene.json" },
    },
    scripts: {},
  });
}

describe("AnimationSystem helpers", () => {
  it("computes exact frame rects with margin, spacing, row, and columns", () => {
    expect(computeFrameRect({ cellWidth: 32, cellHeight: 32 }, 2, 1)).toEqual({
      x: 64,
      y: 32,
      w: 32,
      h: 32,
    });

    expect(
      computeFrameRect({ cellWidth: 16, cellHeight: 24, margin: 2, spacing: 4 }, 3, 2),
    ).toEqual({
      x: 2 + 3 * 20,
      y: 2 + 2 * 28,
      w: 16,
      h: 24,
    });

    // Flat index wrap with columns = 4: frame 5 -> col 1, row 1
    expect(
      computeFrameRect({ cellWidth: 32, cellHeight: 32, columns: 4 }, 5),
    ).toEqual({
      x: 32,
      y: 32,
      w: 32,
      h: 32,
    });

    expect(() => computeFrameRect({ cellWidth: 0, cellHeight: 32 }, 0)).toThrow(RangeError);
    expect(() => computeFrameRect({ cellWidth: 32, cellHeight: 32 }, -1)).toThrow(RangeError);
  });

  it("evaluates easings cleanly with boundary values and monotonicity", () => {
    for (const easing of ["linear", "easeIn", "easeOut", "easeInOut", "quartIn", "quartOut"] as const) {
      expect(evaluateEasing(easing, 0)).toBe(0);
      expect(evaluateEasing(easing, 1)).toBe(1);
      expect(evaluateEasing(easing, -0.5)).toBe(0);
      expect(evaluateEasing(easing, 1.5)).toBe(1);
      let prev = 0;
      for (let i = 1; i <= 10; i++) {
        const cur = evaluateEasing(easing, i / 10);
        expect(cur).toBeGreaterThanOrEqual(prev);
        prev = cur;
      }
    }
    expect(evaluateEasing("easeIn", 0.5)).toBeCloseTo(0.25, 6);
    expect(evaluateEasing("easeOut", 0.5)).toBeCloseTo(0.75, 6);
    expect(evaluateEasing("easeInOut", 0.5)).toBeCloseTo(0.5, 6);
    expect(evaluateEasing("quartIn", 0.5)).toBeCloseTo(0.0625, 6);
    expect(evaluateEasing("quartOut", 0.5)).toBeCloseTo(0.9375, 6);
    expect(evaluateEasing("bounce", 0)).toBe(0);
    expect(evaluateEasing("bounce", 1)).toBeCloseTo(1, 6);
    expect(evaluateEasing("bounce", 0.5)).toBeGreaterThan(0.5);
  });
});

describe("AnimationSystem spritesheet playback & FPS independence", () => {
  function makeAnimatedScene(mode: "loop" | "reset" | "stopAtLast" | "reverse"): SceneDocument {
    return parseSceneDocument({
      formatVersion: 1,
      id: SCENE_MAIN,
      name: "Main",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "hero",
            type: "EntitySprite",
            assetId: TEX_HERO,
            nineSlice: { left: 4, right: 4, top: 4, bottom: 4, width: 64, height: 48 },
            spritesheet: { cellWidth: 32, cellHeight: 32 },
            clips: [{ name: "walk", frames: [0, 1, 2], row: 1, fps: 10, mode }],
            defaultClip: "walk",
          },
        ],
      },
    });
  }

  it("handles loop, stopAtLast, reset, and reverse playback modes with exact tick timing", () => {
    // At 60 Hz tickRate and 10 fps clip, each frame lasts exactly 6 ticks.
    // Tick 0..5 -> frame 0; Tick 5 (6th tick: tick index 5) advances to frame 1;
    // Tick 11 advances to frame 2; Tick 17 completes/wraps!

    // 1. stopAtLast
    const engStop = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_MAIN]: makeAnimatedScene("stopAtLast") },
    });
    const stopFrames: AnimFrameEventPayload[] = [];
    const stopFinished: AnimFinishedEventPayload[] = [];
    engStop.events.on<AnimFrameEventPayload>("anim:frame", (e) => stopFrames.push(e));
    engStop.events.on<AnimFinishedEventPayload>("anim:finished", (e) => stopFinished.push(e));
    const stopSnaps = engStop.stepTicks(24);
    expect(stopFrames.map((e) => [e.tick, e.frame])).toEqual([
      [5, 1],
      [11, 2],
    ]);
    expect(stopFinished.map((e) => [e.tick, e.clip])).toEqual([[17, "walk"]]);
    const lastStopItem = stopSnaps[23]!.items[0];
    expect(lastStopItem?.kind === "sprite" && lastStopItem.anim?.frame).toBe(2);
    expect(lastStopItem?.kind === "sprite" && lastStopItem.anim?.frameRect).toEqual({
      x: 64,
      y: 32,
      w: 32,
      h: 32,
    });
    expect(lastStopItem?.kind === "sprite" && lastStopItem.nineSlice?.width).toBe(64);
    engStop.dispose();

    // 2. reset
    const engReset = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_MAIN]: makeAnimatedScene("reset") },
    });
    const resetFinished: AnimFinishedEventPayload[] = [];
    engReset.events.on<AnimFinishedEventPayload>("anim:finished", (e) => resetFinished.push(e));
    const resetSnaps = engReset.stepTicks(24);
    expect(resetFinished.map((e) => e.tick)).toEqual([17]);
    const lastResetItem = resetSnaps[23]!.items[0];
    expect(lastResetItem?.kind === "sprite" && lastResetItem.anim?.frame).toBe(0);
    engReset.dispose();

    // 3. loop
    const engLoop = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_MAIN]: makeAnimatedScene("loop") },
    });
    const loopFrames: AnimFrameEventPayload[] = [];
    const loopFinished: AnimFinishedEventPayload[] = [];
    engLoop.events.on<AnimFrameEventPayload>("anim:frame", (e) => loopFrames.push(e));
    engLoop.events.on<AnimFinishedEventPayload>("anim:finished", (e) => loopFinished.push(e));
    engLoop.stepTicks(24);
    expect(loopFinished).toEqual([]);
    expect(loopFrames.map((e) => [e.tick, e.frame])).toEqual([
      [5, 1],
      [11, 2],
      [17, 0],
      [23, 1],
    ]);
    engLoop.dispose();

    // 4. reverse (starts at frame 2 -> 1 -> 0 -> finished)
    const engRev = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_MAIN]: makeAnimatedScene("reverse") },
    });
    const revFrames: AnimFrameEventPayload[] = [];
    const revFinished: AnimFinishedEventPayload[] = [];
    engRev.events.on<AnimFrameEventPayload>("anim:frame", (e) => revFrames.push(e));
    engRev.events.on<AnimFinishedEventPayload>("anim:finished", (e) => revFinished.push(e));
    engRev.stepTicks(24);
    expect(revFrames.map((e) => [e.tick, e.frame])).toEqual([
      [5, 1],
      [11, 0],
    ]);
    expect(revFinished.map((e) => e.tick)).toEqual([17]);
    engRev.dispose();
  });

  it("produces identical frame transitions and anim:finished ticks at 30, 60, and 144 simulated FPS", () => {
    const runAtFps = (renderFps: number) => {
      const engine = new Engine({
        manifest: makeManifest(),
        scenes: { [SCENE_MAIN]: makeAnimatedScene("stopAtLast") },
      });
      const events: string[] = [];
      const snapshots: string[] = [];
      engine.events.on<AnimFrameEventPayload>("anim:frame", (e) =>
        events.push(`frame:${e.tick}:${e.frame}`),
      );
      engine.events.on<AnimFinishedEventPayload>("anim:finished", (e) =>
        events.push(`finished:${e.tick}:${e.clip}`),
      );
      engine.onSnapshot((snap) => snapshots.push(JSON.stringify(snap)));

      const frameDt = 1 / renderFps;
      const totalFrames = renderFps; // exactly 1.0s
      for (let i = 0; i < totalFrames; i++) {
        engine.advance(frameDt);
      }
      engine.dispose();
      return { events, snapshots };
    };

    const r30 = runAtFps(30);
    const r60 = runAtFps(60);
    const r144 = runAtFps(144);

    expect(r30.events).toEqual(r60.events);
    expect(r144.events).toEqual(r60.events);
    expect(r30.snapshots).toEqual(r60.snapshots);
    expect(r144.snapshots).toEqual(r60.snapshots);
  });
});

describe("AnimationSystem transform tweens & validation", () => {
  it("animates Entity transform, alpha, and EntityTilingSprite tilePosition across once/loop/pingPong", () => {
    const doc = parseSceneDocument({
      formatVersion: 1,
      id: SCENE_MAIN,
      name: "Tweens",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "hero",
            type: "EntitySprite",
            assetId: TEX_HERO,
            alpha: 1,
            transform: { x: 0, y: 10 },
            tweens: [
              { id: "moveX", property: "x", from: 0, to: 100, durationTicks: 10, easing: "linear", loop: "once" },
              { id: "fade", property: "alpha", from: 1, to: 0.2, durationTicks: 10, easing: "easeInOut", loop: "once" },
              { id: "bob", property: "y", from: 10, to: 30, durationTicks: 4, easing: "linear", loop: "pingPong" },
            ],
          },
          {
            id: "bg",
            type: "EntityTilingSprite",
            assetId: TEX_BG,
            width: 256,
            height: 256,
            tweens: [
              { id: "scroll", property: "tilePositionX", from: 0, to: 64, durationTicks: 8, easing: "linear", loop: "loop" },
            ],
          },
        ],
      },
    });

    const engine = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_MAIN]: doc },
    });
    const finished: TweenFinishedEventPayload[] = [];
    engine.events.on<TweenFinishedEventPayload>("tween:finished", (e) => finished.push(e));

    engine.stepTicks(5);
    const hero = engine.currentScene.findById("hero") as EntitySprite;
    const bg = engine.currentScene.findById("bg") as EntityTilingSprite;
    expect(hero.transform.x).toBeCloseTo(50, 5);
    expect(hero.alpha).toBeCloseTo(0.6, 5);
    // bob: 4 ticks up to 30, tick 5 goes back down 1/4 of 20 -> 25
    expect(hero.transform.y).toBeCloseTo(25, 5);
    expect(bg.tilePositionX).toBeCloseTo(40, 5);

    engine.stepTicks(5);
    expect(hero.transform.x).toBe(100);
    expect(hero.alpha).toBeCloseTo(0.2, 5);
    expect(finished.map((f) => [f.tweenId, f.tick])).toEqual([
      ["moveX", 9],
      ["fade", 9],
    ]);
    // scroll wrapped at tick 8 -> at tick 10 elapsedTicks=2 -> 16
    expect(bg.tilePositionX).toBeCloseTo(16, 5);
    engine.dispose();
  });

  it("supports tween delaySec and durationSec at fixed dt", () => {
    const doc = parseSceneDocument({
      formatVersion: 1,
      id: SCENE_MAIN,
      name: "DelayedTween",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "hero",
            type: "EntitySprite",
            assetId: TEX_HERO,
            transform: { x: 0, y: 0 },
            tweens: [
              {
                id: "delayedMove",
                property: "x",
                from: 0,
                to: 60,
                delaySec: 0.5,
                durationSec: 1.0,
                easing: "quartOut",
                loop: "once",
              },
            ],
          },
        ],
      },
    });

    const engine = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_MAIN]: doc },
    });
    const hero = engine.currentScene.findById("hero") as EntitySprite;

    // 30 ticks = 0.5s delay -> still at x = 0
    engine.stepTicks(30);
    expect(hero.transform.x).toBe(0);

    // 30 more ticks = 0.5s into 1.0s quartOut tween -> quartOut(0.5) * 60 = 56.25
    engine.stepTicks(30);
    expect(hero.transform.x).toBeCloseTo(56.25, 4);

    // 30 more ticks = complete -> x = 60
    engine.stepTicks(30);
    expect(hero.transform.x).toBe(60);
    engine.dispose();
  });

  it("rejects malformed spritesheet, clips, and tweens with SchemaValidationError / RangeError", () => {
    expect(() =>
      parseSceneDocument({
        formatVersion: 1,
        id: "bad",
        name: "Bad",
        root: {
          id: "root",
          type: "Scene",
          children: [
            {
              id: "hero",
              type: "EntitySprite",
              assetId: TEX_HERO,
              clips: [{ name: "walk", frames: [], fps: 10, mode: "loop" }],
            },
          ],
        },
      }),
    ).toThrow(SchemaValidationError);

    expect(() =>
      parseSceneDocument({
        formatVersion: 1,
        id: "bad2",
        name: "Bad2",
        root: {
          id: "root",
          type: "Scene",
          children: [
            {
              id: "hero",
              type: "EntitySprite",
              assetId: TEX_HERO,
              tweens: [{ id: "t1", property: "x", to: 10, durationTicks: 0 }],
            },
          ],
        },
      }),
    ).toThrow(SchemaValidationError);
  });
});
