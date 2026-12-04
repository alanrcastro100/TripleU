import {
  CyclicSceneInstanceError,
  Script,
  parseProjectManifest,
  parseSceneDocument,
  type EntitySprite,
  type ProjectManifest,
  type SceneDocument,
  type ScriptContext,
} from "@tripleu/runtime";
import { describe, expect, it } from "vitest";
import { projectSceneToSnapshot } from "./DocumentSnapshotProjector.js";
import { EditorDocument } from "./EditorDocument.js";
import { PlaySession } from "./PlaySession.js";
import {
  createAddSceneInstanceCommand,
  createNewSceneCommand,
  createPruneStaleOverridesCommand,
  createRevertAllOverridesCommand,
  createRevertOverrideFieldCommand,
  createSetInstanceOverrideCommand,
  listOverriddenFields,
  resolveInstanceInspection,
  wouldCreateSceneCycle,
} from "./scene-instance-editor.js";
import { findSerializedNode } from "./scene-commands.js";

const TEX_PORTRAIT = "3f0c4d2e-1111-4a2b-8c3d-000000000001";
const SCRIPT_PORTRAIT = "e3c7d2a4-0d5f-4e33-b04c-333333333301";
const SCENE_LEVEL = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";
const SCENE_PORTRAIT = "d2b8e1f3-9c4e-4d22-af3b-222222222222";

function makeFixture(): {
  manifest: ProjectManifest;
  level: SceneDocument;
  portrait: SceneDocument;
  doc: EditorDocument;
} {
  const manifest = parseProjectManifest({
    formatVersion: 1,
    name: "Editor Composable Test",
    seed: 777,
    entrySceneId: SCENE_LEVEL,
    settings: {
      tickRate: 60,
      maxCatchUpTicks: 5,
      viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
      physics: { adapter: "simple" },
    },
    assets: {
      [TEX_PORTRAIT]: { key: "textures.portrait", type: "texture", path: "art/portrait.png" },
    },
    scenes: {
      [SCENE_LEVEL]: { key: "scenes.level1", path: "scenes/level1.u3scene.json" },
      [SCENE_PORTRAIT]: { key: "scenes.portrait", path: "scenes/portrait.u3scene.json" },
    },
    scripts: {
      [SCRIPT_PORTRAIT]: { key: "scripts.portrait", path: "scripts/portrait.ts" },
    },
  });

  const portrait = parseSceneDocument({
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
          transform: { x: 10, y: 12, scaleX: 1, scaleY: 1 },
          scripts: [{ scriptId: SCRIPT_PORTRAIT, props: { speed: 10, mood: "calm" } }],
        },
      ],
    },
  });

  const level = parseSceneDocument({
    formatVersion: 1,
    id: SCENE_LEVEL,
    name: "Level 1",
    root: {
      id: "root",
      type: "Scene",
      name: "Level1",
      children: [],
    },
  });

  const doc = new EditorDocument({
    projectDir: "/proj",
    manifestPath: "/proj/game.u3proj",
    manifest,
    scenes: { [SCENE_LEVEL]: level, [SCENE_PORTRAIT]: portrait },
    activeSceneId: SCENE_LEVEL,
    dirtyManifest: false,
    dirtySceneIds: [],
  });

  return { manifest, level, portrait, doc };
}

describe("scene-instance-editor core", () => {
  it("detects direct and indirect cycles while allowing acyclic & diamond DAGs", () => {
    const { doc } = makeFixture();
    expect(wouldCreateSceneCycle(SCENE_LEVEL, SCENE_PORTRAIT, doc.state.scenes)).toBeNull();
    expect(wouldCreateSceneCycle(SCENE_LEVEL, SCENE_LEVEL, doc.state.scenes)).toEqual([
      SCENE_LEVEL,
      SCENE_LEVEL,
    ]);

    // Add portrait to level -> now instancing level inside portrait would create a cycle
    doc.execute(
      createAddSceneInstanceCommand(SCENE_LEVEL, "root", {
        id: "hud_portrait",
        type: "SceneInstance",
        name: "HeroPortrait",
        instanceOf: SCENE_PORTRAIT,
      }),
    );

    expect(wouldCreateSceneCycle(SCENE_PORTRAIT, SCENE_LEVEL, doc.state.scenes)).toEqual([
      SCENE_PORTRAIT,
      SCENE_LEVEL,
      SCENE_PORTRAIT,
    ]);

    expect(() =>
      doc.execute(
        createAddSceneInstanceCommand(SCENE_PORTRAIT, "root", {
          id: "bad_cycle",
          type: "SceneInstance",
          instanceOf: SCENE_LEVEL,
        }),
      ),
    ).toThrow(CyclicSceneInstanceError);
  });

  it("supports undoable override authoring, inspection, single-field revert, and full revert", () => {
    const { doc } = makeFixture();

    doc.execute(
      createAddSceneInstanceCommand(SCENE_LEVEL, "root", {
        id: "hud_portrait",
        type: "SceneInstance",
        name: "HeroPortrait",
        instanceOf: SCENE_PORTRAIT,
        overrides: {
          root: { space: "screen", transform: { x: 96, y: 624 } },
        },
      }),
    );

    // Override child tint, transform.x, and script prop
    doc.execute(
      createSetInstanceOverrideCommand(SCENE_LEVEL, "hud_portrait", "root/face", {
        tint: 0xff0000,
        transform: { x: 42 },
        scripts: [{ scriptId: SCRIPT_PORTRAIT, props: { mood: "angry" } }],
      }),
    );

    // Source scene must remain untouched
    const sourceFace = findSerializedNode(doc.state.scenes[SCENE_PORTRAIT]!.root, "face");
    expect(sourceFace?.tint).toBe(0xffffff);
    expect(sourceFace?.transform?.x).toBe(10);

    const inspection = resolveInstanceInspection(
      doc.state.scenes[SCENE_LEVEL]!,
      "hud_portrait",
      "root/face",
      doc.state.scenes,
    );
    expect(inspection.baseNode?.tint).toBe(0xffffff);
    expect(inspection.effectiveNode?.tint).toBe(0xff0000);
    expect(inspection.effectiveNode?.transform?.x).toBe(42);
    expect(inspection.effectiveNode?.transform?.y).toBe(12);
    expect(inspection.overriddenFields.has("tint")).toBe(true);
    expect(inspection.overriddenFields.has("transform.x")).toBe(true);
    expect(inspection.overriddenFields.has(`scripts.${SCRIPT_PORTRAIT}.props.mood`)).toBe(true);

    // Revert single field: transform.x -> prunes empty transform object
    doc.execute(
      createRevertOverrideFieldCommand(SCENE_LEVEL, "hud_portrait", "root/face", "transform.x"),
    );
    const afterRevertTf = findSerializedNode(doc.state.scenes[SCENE_LEVEL]!.root, "hud_portrait");
    expect(afterRevertTf?.overrides?.["root/face"]?.transform).toBeUndefined();
    expect(afterRevertTf?.overrides?.["root/face"]?.tint).toBe(0xff0000);

    // Revert script prop
    doc.execute(
      createRevertOverrideFieldCommand(
        SCENE_LEVEL,
        "hud_portrait",
        "root/face",
        `scripts.${SCRIPT_PORTRAIT}.props.mood`,
      ),
    );
    expect(
      findSerializedNode(doc.state.scenes[SCENE_LEVEL]!.root, "hud_portrait")?.overrides?.[
        "root/face"
      ]?.scripts,
    ).toBeUndefined();

    // Undo restores script prop
    doc.undo();
    expect(
      listOverriddenFields(
        findSerializedNode(doc.state.scenes[SCENE_LEVEL]!.root, "hud_portrait")?.overrides?.[
          "root/face"
        ],
      ).has(`scripts.${SCRIPT_PORTRAIT}.props.mood`),
    ).toBe(true);

    // Revert all overrides on entire instance -> prunes overrides object completely
    doc.execute(createRevertAllOverridesCommand(SCENE_LEVEL, "hud_portrait"));
    expect(
      findSerializedNode(doc.state.scenes[SCENE_LEVEL]!.root, "hud_portrait")?.overrides,
    ).toBeUndefined();

    // Undo restores all overrides
    doc.undo();
    expect(
      findSerializedNode(doc.state.scenes[SCENE_LEVEL]!.root, "hud_portrait")?.overrides?.root
        ?.space,
    ).toBe("screen");
  });

  it("detects and prunes stale override paths", () => {
    const { doc } = makeFixture();
    doc.execute(
      createAddSceneInstanceCommand(SCENE_LEVEL, "root", {
        id: "hud_portrait",
        type: "SceneInstance",
        instanceOf: SCENE_PORTRAIT,
        overrides: {
          root: { space: "screen" },
          "root/deleted_child": { alpha: 0.2 },
        },
      }),
    );

    const before = resolveInstanceInspection(
      doc.state.scenes[SCENE_LEVEL]!,
      "hud_portrait",
      "root",
      doc.state.scenes,
    );
    expect(before.staleOverridePaths).toEqual(["root/deleted_child"]);

    doc.execute(createPruneStaleOverridesCommand(SCENE_LEVEL, "hud_portrait"));
    const after = resolveInstanceInspection(
      doc.state.scenes[SCENE_LEVEL]!,
      "hud_portrait",
      "root",
      doc.state.scenes,
    );
    expect(after.staleOverridePaths).toEqual([]);
    expect(after.effectiveNode?.space).toBe("screen");
  });

  it("creates new scenes cleanly with undo/redo", () => {
    const { doc } = makeFixture();
    doc.execute(
      createNewSceneCommand({
        sceneId: "new-scene-uuid",
        name: "HUD Panel",
        key: "scenes.hudPanel",
        relPath: "scenes/hud-panel.u3scene.json",
      }),
    );
    expect(doc.state.scenes["new-scene-uuid"]?.name).toBe("HUD Panel");
    expect(doc.state.manifest.scenes["new-scene-uuid"]?.key).toBe("scenes.hudPanel");

    doc.undo();
    expect(doc.state.scenes["new-scene-uuid"]).toBeUndefined();
    expect(doc.state.manifest.scenes["new-scene-uuid"]).toBeUndefined();
  });

  it("projects SceneInstance subtrees in Edit Mode and handles broken/cyclic instances without crashing", () => {
    const { doc } = makeFixture();
    doc.execute(
      createAddSceneInstanceCommand(SCENE_LEVEL, "root", {
        id: "hud_portrait",
        type: "SceneInstance",
        instanceOf: SCENE_PORTRAIT,
        overrides: {
          root: { space: "screen", transform: { x: 100, y: 200 } },
        },
      }),
    );
    doc.execute(
      createAddSceneInstanceCommand(SCENE_LEVEL, "root", {
        id: "broken_inst",
        type: "SceneInstance",
        instanceOf: "non-existent-scene",
      }),
    );

    const projected = projectSceneToSnapshot({
      manifest: doc.state.manifest,
      scene: doc.state.scenes[SCENE_LEVEL]!,
      scenes: doc.state.scenes,
    });

    const faceItem = projected.snapshot.items.find((i) => i.entityId === "hud_portrait/face");
    expect(faceItem).toBeDefined();
    expect(faceItem?.space).toBe("screen");
    expect(faceItem?.x).toBe(110);
    expect(faceItem?.y).toBe(212);
    expect(projected.missingSceneInstanceNodeIds).toEqual(["broken_inst"]);
    expect(projected.cyclicSceneInstances).toEqual([]);
  });

  it("runs PlaySession from unsaved in-memory EditorDocument with static SceneInstance and ctx.scenes.instantiate()", () => {
    const { doc } = makeFixture();
    doc.execute(
      createAddSceneInstanceCommand(SCENE_LEVEL, "root", {
        id: "hud_portrait",
        type: "SceneInstance",
        instanceOf: SCENE_PORTRAIT,
        overrides: {
          root: { space: "screen", transform: { x: 50, y: 60 } },
        },
      }),
    );

    class PortraitScript extends Script<EntitySprite> {
      override onTick(_dt: number, ctx: ScriptContext): void {
        if (ctx.tick === 1 && this.node.id === "hud_portrait/face") {
          ctx.scenes.instantiate(SCENE_PORTRAIT, {
            overrides: { root: { space: "screen", transform: { x: 300, y: 400 } } },
          });
        }
      }
    }

    const session = new PlaySession({
      manifest: structuredClone(doc.state.manifest),
      scenes: structuredClone(doc.state.scenes),
      entrySceneId: SCENE_LEVEL,
      scripts: { [SCRIPT_PORTRAIT]: PortraitScript },
    });

    const snap1 = session.stepSingleTick();
    expect(snap1?.items.some((i) => i.entityId === "hud_portrait/face")).toBe(true);
    const snap2 = session.stepSingleTick();
    expect(snap2?.items.some((i) => i.entityId === "dyn_1/face")).toBe(true);
    session.dispose();
  });
});
