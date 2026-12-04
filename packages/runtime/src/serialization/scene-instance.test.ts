import { describe, expect, it } from "vitest";
import { Engine } from "../Engine.js";
import { EntitySprite } from "../scene/EntitySprite.js";
import { EntityText } from "../scene/EntityText.js";
import { Script } from "../scripting/Script.js";
import type { ScriptContext } from "../scripting/ScriptContext.js";
import {
  CyclicSceneInstanceError,
  InvalidOverridePathError,
  MissingAssetError,
  SchemaValidationError,
} from "./errors.js";
import {
  expandSceneInstance,
  findSceneInstanceCycle,
  mergeSerializedNodeOverride,
} from "./scene-instance.js";
import {
  parseProjectManifest,
  parseSceneDocument,
  type ProjectManifest,
  type SceneDocument,
} from "./serializers.js";

const TEX_PORTRAIT = "3f0c4d2e-1111-4a2b-8c3d-000000000001";
const TEX_BADGE = "3f0c4d2e-1111-4a2b-8c3d-000000000002";
const SCRIPT_PORTRAIT = "e3c7d2a4-0d5f-4e33-b04c-333333333301";
const SCRIPT_SPAWNER = "e3c7d2a4-0d5f-4e33-b04c-333333333302";
const SCENE_LEVEL1 = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";
const SCENE_PORTRAIT = "d2b8e1f3-9c4e-4d22-af3b-222222222222";
const SCENE_BADGE = "d2b8e1f3-9c4e-4d22-af3b-333333333333";

function makeManifest(entrySceneId = SCENE_LEVEL1): ProjectManifest {
  return parseProjectManifest({
    formatVersion: 1,
    name: "Composable Scenes Test",
    seed: 424242,
    entrySceneId,
    settings: {
      tickRate: 60,
      maxCatchUpTicks: 5,
      viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
      physics: { adapter: "simple" },
    },
    assets: {
      [TEX_PORTRAIT]: { key: "textures.portrait", type: "texture", path: "art/portrait.png" },
      [TEX_BADGE]: { key: "textures.badge", type: "texture", path: "art/badge.png" },
    },
    scenes: {
      [SCENE_LEVEL1]: { key: "scenes.level1", path: "levels/level1.u3scene.json" },
      [SCENE_PORTRAIT]: { key: "scenes.portrait", path: "ui/portrait.u3scene.json" },
      [SCENE_BADGE]: { key: "scenes.badge", path: "ui/badge.u3scene.json" },
    },
    scripts: {
      [SCRIPT_PORTRAIT]: { key: "scripts.portrait", path: "scripts/portrait.ts" },
      [SCRIPT_SPAWNER]: { key: "scripts.spawner", path: "scripts/spawner.ts" },
    },
  });
}

function makeBadgeScene(): SceneDocument {
  return parseSceneDocument({
    formatVersion: 1,
    id: SCENE_BADGE,
    name: "Badge",
    root: {
      id: "root",
      type: "Scene",
      name: "BadgeRoot",
      children: [
        {
          id: "icon",
          type: "EntitySprite",
          name: "BadgeIcon",
          assetId: TEX_BADGE,
          tint: 0xffffff,
          alpha: 1,
          transform: { x: 10, y: -12, scaleX: 1, scaleY: 1 },
        },
      ],
    },
  });
}

function makePortraitScene(withBadge = false): SceneDocument {
  return parseSceneDocument({
    formatVersion: 1,
    id: SCENE_PORTRAIT,
    name: "CharacterPortrait",
    root: {
      id: "root",
      type: "Scene",
      name: "PortraitRoot",
      children: [
        {
          id: "face",
          type: "EntitySprite",
          name: "Face",
          assetId: TEX_PORTRAIT,
          tint: 0xffffff,
          alpha: 1,
          zIndex: 5,
          transform: { x: 16, y: 20, scaleX: 1, scaleY: 1, anchorX: 0.5, anchorY: 0.5 },
          collider: { shape: "box", width: 32, height: 32, isTrigger: true, layer: 1, mask: 1 },
          scripts: [
            {
              scriptId: SCRIPT_PORTRAIT,
              props: { blinkInterval: 30, label: "hero" },
            },
          ],
          children: [
            {
              id: "caption",
              type: "EntityText",
              name: "Caption",
              text: "Hero",
              mode: "standard",
              style: { fontSize: 18, fill: 0xffffff },
              transform: { x: 0, y: 40 },
            },
          ],
        },
        ...(withBadge
          ? [
              {
                id: "badge",
                type: "SceneInstance",
                name: "PortraitBadge",
                instanceOf: SCENE_BADGE,
                overrides: {
                  root: { transform: { x: 24, y: -24 } },
                  "root/icon": { alpha: 0.75 },
                },
              },
            ]
          : []),
      ],
    },
  });
}

describe("SceneInstance expansion & overrides", () => {
  it("shallow-merges node fields and deep-merges transform, style, and scripts[].props", () => {
    const merged = mergeSerializedNodeOverride(
      {
        id: "face",
        type: "EntityText",
        text: "Base",
        tint: 0xffffff,
        transform: { x: 10, y: 20, scaleX: 2, anchorX: 0.5 },
        style: { fontSize: 16, fill: 0xffffff },
        scripts: [
          { scriptId: SCRIPT_PORTRAIT, props: { blinkInterval: 30, label: "base" } },
        ],
      },
      {
        id: "hacked_id",
        type: "Camera",
        text: "Overridden",
        transform: { x: 99 },
        style: { fontSize: 24, fill: 0x00ff00 },
        scripts: [
          { scriptId: SCRIPT_PORTRAIT, props: { label: "boss" } },
          { scriptId: SCRIPT_SPAWNER, props: { count: 2 } },
        ],
      },
    );

    expect(merged.id).toBe("face");
    expect(merged.type).toBe("EntityText");
    expect(merged.text).toBe("Overridden");
    expect(merged.tint).toBe(0xffffff);
    expect(merged.transform).toEqual({ x: 99, y: 20, scaleX: 2, anchorX: 0.5 });
    expect(merged.style).toEqual({ fontSize: 24, fill: 0x00ff00 });
    expect(merged.scripts).toEqual([
      { scriptId: SCRIPT_PORTRAIT, props: { blinkInterval: 30, label: "boss" } },
      { scriptId: SCRIPT_SPAWNER, props: { count: 2 } },
    ]);
  });

  it("expands multi-level nested SceneInstances with deterministic prefixed IDs and outer override precedence", () => {
    const badge = makeBadgeScene();
    const portrait = makePortraitScene(true);
    const docs: Record<string, SceneDocument> = {
      [SCENE_BADGE]: badge,
      [SCENE_PORTRAIT]: portrait,
    };

    const expanded = expandSceneInstance(
      {
        id: "hud_portrait",
        type: "SceneInstance",
        name: "HeroPortrait",
        instanceOf: SCENE_PORTRAIT,
        overrides: {
          root: { space: "screen", transform: { x: 96, y: 624 } },
          "root/face/caption": { text: "Commander" },
          "root/badge/icon": { tint: 0xff0000 },
        },
      },
      {
        resolveScene: (id) => docs[id],
        activeSceneStack: [SCENE_LEVEL1],
      },
    );

    expect(expanded.staleOverridePaths).toEqual([]);
    expect(expanded.missingSceneId).toBeNull();
    expect(expanded.root.id).toBe("hud_portrait");
    expect(expanded.root.type).toBe("Entity");
    expect(expanded.root.space).toBe("screen");
    expect(expanded.root.transform).toEqual({ x: 96, y: 624 });

    const face = expanded.root.children?.[0];
    expect(face?.id).toBe("hud_portrait/face");
    expect(face?.children?.[0]?.id).toBe("hud_portrait/face/caption");
    expect(face?.children?.[0]?.text).toBe("Commander");

    const badgeNode = expanded.root.children?.[1];
    expect(badgeNode?.id).toBe("hud_portrait/badge");
    expect(badgeNode?.transform).toEqual({ x: 24, y: -24 });

    const iconNode = badgeNode?.children?.[0];
    expect(iconNode?.id).toBe("hud_portrait/badge/icon");
    // Inner override (alpha: 0.75) + outer override (tint: 0xff0000) both preserved
    expect(iconNode?.alpha).toBe(0.75);
    expect(iconNode?.tint).toBe(0xff0000);
  });

  it("allows diamond DAG scene dependencies without false cycle errors", () => {
    const d = makeBadgeScene();
    const b = parseSceneDocument({
      formatVersion: 1,
      id: "scene_b",
      name: "B",
      root: {
        id: "root",
        type: "Scene",
        children: [{ id: "d1", type: "SceneInstance", instanceOf: SCENE_BADGE }],
      },
    });
    const c = parseSceneDocument({
      formatVersion: 1,
      id: "scene_c",
      name: "C",
      root: {
        id: "root",
        type: "Scene",
        children: [{ id: "d2", type: "SceneInstance", instanceOf: SCENE_BADGE }],
      },
    });
    const a = parseSceneDocument({
      formatVersion: 1,
      id: "scene_a",
      name: "A",
      root: {
        id: "root",
        type: "Scene",
        children: [
          { id: "left", type: "SceneInstance", instanceOf: "scene_b" },
          { id: "right", type: "SceneInstance", instanceOf: "scene_c" },
        ],
      },
    });

    const docs: Record<string, SceneDocument> = {
      scene_a: a,
      scene_b: b,
      scene_c: c,
      [SCENE_BADGE]: d,
    };

    expect(findSceneInstanceCycle("scene_a", "scene_b", (id) => docs[id])).toBeNull();
    expect(findSceneInstanceCycle("scene_a", "scene_c", (id) => docs[id])).toBeNull();

    const engine = new Engine({
      manifest: makeManifest("scene_a"),
      scenes: docs,
    });
    expect(engine.currentScene.findById("left/d1/icon")).toBeInstanceOf(EntitySprite);
    expect(engine.currentScene.findById("right/d2/icon")).toBeInstanceOf(EntitySprite);
    engine.dispose();
  });

  it("throws CyclicSceneInstanceError on direct and indirect circular references", () => {
    const selfCycle = parseSceneDocument({
      formatVersion: 1,
      id: "scene_self",
      name: "Self",
      root: {
        id: "root",
        type: "Scene",
        children: [{ id: "loop", type: "SceneInstance", instanceOf: "scene_self" }],
      },
    });

    expect(
      findSceneInstanceCycle("scene_self", "scene_self", (id) =>
        id === "scene_self" ? selfCycle : undefined,
      ),
    ).toEqual(["scene_self", "scene_self"]);

    expect(
      () =>
        new Engine({
          manifest: makeManifest("scene_self"),
          scenes: { scene_self: selfCycle },
        }),
    ).toThrow(CyclicSceneInstanceError);

    const sA = parseSceneDocument({
      formatVersion: 1,
      id: "A",
      name: "A",
      root: {
        id: "root",
        type: "Scene",
        children: [{ id: "inst_b", type: "SceneInstance", instanceOf: "B" }],
      },
    });
    const sB = parseSceneDocument({
      formatVersion: 1,
      id: "B",
      name: "B",
      root: {
        id: "root",
        type: "Scene",
        children: [{ id: "inst_c", type: "SceneInstance", instanceOf: "C" }],
      },
    });
    const sC = parseSceneDocument({
      formatVersion: 1,
      id: "C",
      name: "C",
      root: {
        id: "root",
        type: "Scene",
        children: [{ id: "inst_a", type: "SceneInstance", instanceOf: "A" }],
      },
    });
    const docs: Record<string, SceneDocument> = { A: sA, B: sB, C: sC };

    try {
      new Engine({ manifest: makeManifest("A"), scenes: docs });
      expect.unreachable("Should have thrown CyclicSceneInstanceError");
    } catch (err) {
      expect(err).toBeInstanceOf(CyclicSceneInstanceError);
      expect((err as CyclicSceneInstanceError).cycle).toEqual(["A", "B", "C", "A"]);
    }
  });

  it("throws InvalidOverridePathError in strict mode and records staleOverridePaths in non-strict mode", () => {
    const portrait = makePortraitScene();
    const docs: Record<string, SceneDocument> = { [SCENE_PORTRAIT]: portrait };

    expect(() =>
      expandSceneInstance(
        {
          id: "hud",
          type: "SceneInstance",
          instanceOf: SCENE_PORTRAIT,
          overrides: { "root/nonexistent": { tint: 0xff0000 } },
        },
        { resolveScene: (id) => docs[id], strictOverrides: true },
      ),
    ).toThrow(InvalidOverridePathError);

    const relaxed = expandSceneInstance(
      {
        id: "hud",
        type: "SceneInstance",
        instanceOf: SCENE_PORTRAIT,
        overrides: { "root/nonexistent": { tint: 0xff0000 } },
      },
      { resolveScene: (id) => docs[id], strictOverrides: false },
    );
    expect(relaxed.staleOverridePaths).toEqual(["root/nonexistent"]);
  });

  it("validates SceneInstance overrides schema in parseSceneDocument", () => {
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
              id: "inst",
              type: "SceneInstance",
              instanceOf: SCENE_PORTRAIT,
              overrides: { face: { tint: 0xff0000 } }, // missing "root/" prefix
            },
          ],
        },
      }),
    ).toThrow(SchemaValidationError);
  });
});

describe("Engine static SceneInstance & dynamic ctx.scenes.instantiate()", () => {
  it("propagates screen space and world transforms for static SceneInstance and executes scripts", () => {
    class PortraitScript extends Script<EntitySprite> {
      blinkInterval = 30;
      label = "default";
      ticks = 0;

      override onTick(_dt: number, _ctx: ScriptContext): void {
        this.ticks++;
        if (this.ticks % this.blinkInterval === 0) {
          this.node.alpha = this.node.alpha === 1 ? 0.5 : 1;
        }
      }
    }

    const level1 = parseSceneDocument({
      formatVersion: 1,
      id: SCENE_LEVEL1,
      name: "Level 1",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "hud_left",
            type: "SceneInstance",
            name: "LeftPortrait",
            instanceOf: SCENE_PORTRAIT,
            overrides: {
              root: { space: "screen", transform: { x: 96, y: 624 } },
              "root/face": {
                scripts: [{ scriptId: SCRIPT_PORTRAIT, props: { blinkInterval: 2, label: "L" } }],
              },
              "root/face/caption": { text: "Left" },
            },
          },
          {
            id: "hud_right",
            type: "SceneInstance",
            name: "RightPortrait",
            instanceOf: SCENE_PORTRAIT,
            overrides: {
              root: { space: "screen", transform: { x: 1184, y: 624 } },
              "root/face/caption": { text: "Right" },
            },
          },
        ],
      },
    });

    const engine = new Engine({
      manifest: makeManifest(SCENE_LEVEL1),
      scenes: {
        [SCENE_LEVEL1]: level1,
        [SCENE_PORTRAIT]: makePortraitScene(),
      },
      scripts: { [SCRIPT_PORTRAIT]: PortraitScript },
    });

    const snapshots = engine.stepTicks(2);
    const snap = snapshots[1]!;

    const leftFace = snap.items.find((i) => i.entityId === "hud_left/face");
    const leftCaption = snap.items.find((i) => i.entityId === "hud_left/face/caption");
    const rightFace = snap.items.find((i) => i.entityId === "hud_right/face");

    expect(leftFace).toBeDefined();
    expect(leftFace?.space).toBe("screen");
    expect(leftFace?.x).toBe(96 + 16);
    expect(leftFace?.y).toBe(624 + 20);
    // Overridden blinkInterval: 2 flipped alpha on tick 2
    expect(leftFace?.alpha).toBe(0.5);

    expect(leftCaption?.space).toBe("screen");
    expect(leftCaption?.kind === "text" && leftCaption.text).toBe("Left");

    expect(rightFace?.space).toBe("screen");
    expect(rightFace?.x).toBe(1184 + 16);
    expect(rightFace?.alpha).toBe(1);

    expect(engine.currentScene.findById("hud_left/face/caption")).toBeInstanceOf(EntityText);
    engine.dispose();
  });

  it("supports dynamic ctx.scenes.instantiate() with deterministic replay and clean destroy", () => {
    const lifecycleLog: string[] = [];

    class PortraitBehavior extends Script<EntitySprite> {
      override onAttach(_ctx: ScriptContext): void {
        lifecycleLog.push(`attach:${this.node.id}`);
      }
      override onReady(ctx: ScriptContext): void {
        lifecycleLog.push(`ready:${this.node.id}:${ctx.rng().toFixed(4)}`);
      }
      override onDetach(_ctx: ScriptContext): void {
        lifecycleLog.push(`detach:${this.node.id}`);
      }
    }

    class SpawnerScript extends Script {
      private spawnedId: string | null = null;

      override onTick(_dt: number, ctx: ScriptContext): void {
        if (ctx.tick === 1) {
          const portrait = ctx.scenes.instantiate(SCENE_PORTRAIT, {
            parent: ctx.scenes.current,
            overrides: {
              root: { space: "screen", transform: { x: 200, y: 300 } },
              "root/face/caption": { text: "Dynamic!" },
            },
          });
          this.spawnedId = portrait.id;
        }
        if (ctx.tick === 4 && this.spawnedId) {
          const node = ctx.scenes.findById(this.spawnedId);
          if (node) ctx.scenes.destroy(node);
        }
      }
    }

    const level = parseSceneDocument({
      formatVersion: 1,
      id: SCENE_LEVEL1,
      name: "Level 1",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "spawner",
            type: "Node",
            scripts: [{ scriptId: SCRIPT_SPAWNER }],
          },
        ],
      },
    });

    const runOnce = () => {
      lifecycleLog.length = 0;
      const engine = new Engine({
        manifest: makeManifest(SCENE_LEVEL1),
        scenes: {
          [SCENE_LEVEL1]: level,
          [SCENE_PORTRAIT]: makePortraitScene(),
        },
        scripts: {
          [SCRIPT_PORTRAIT]: PortraitBehavior,
          [SCRIPT_SPAWNER]: SpawnerScript,
        },
      });
      const snaps = engine.stepTicks(6);
      const logCopy = [...lifecycleLog];
      engine.dispose();
      return { snaps, logCopy };
    };

    const run1 = runOnce();
    const run2 = runOnce();

    // Byte-identical replay across runs
    expect(JSON.stringify(run1.snaps)).toBe(JSON.stringify(run2.snaps));
    expect(run1.logCopy).toEqual(run2.logCopy);

    // Spawned on tick 1 -> rendered on tick 1, script attached/ready in Phase 2 of tick 2
    expect(run1.snaps[1]!.items.some((i) => i.entityId === "dyn_1/face")).toBe(true);
    expect(run1.logCopy[0]).toBe("attach:dyn_1/face");
    expect(run1.logCopy[1]?.startsWith("ready:dyn_1/face:")).toBe(true);

    // Destroyed on tick 4 -> detached in Phase 7 and absent from tick 4 snapshot
    expect(run1.logCopy).toContain("detach:dyn_1/face");
    expect(run1.snaps[4]!.items.some((i) => i.entityId === "dyn_1/face")).toBe(false);
  });

  it("throws MissingAssetError when ctx.scenes.instantiate references an unregistered scene", () => {
    class BadSpawner extends Script {
      override onTick(_dt: number, ctx: ScriptContext): void {
        ctx.scenes.instantiate("missing-scene-uuid");
      }
    }

    const level = parseSceneDocument({
      formatVersion: 1,
      id: SCENE_LEVEL1,
      name: "Level 1",
      root: {
        id: "root",
        type: "Scene",
        children: [{ id: "s", type: "Node", scripts: [{ scriptId: SCRIPT_SPAWNER }] }],
      },
    });

    const engine = new Engine({
      manifest: makeManifest(SCENE_LEVEL1),
      scenes: { [SCENE_LEVEL1]: level },
      scripts: { [SCRIPT_SPAWNER]: BadSpawner },
    });

    expect(() => engine.stepTicks(1)).toThrow(MissingAssetError);
    engine.dispose();
  });
});
