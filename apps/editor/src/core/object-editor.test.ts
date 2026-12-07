import { parseProjectManifest, parseSceneDocument } from "@tripleu/runtime";
import { describe, expect, it } from "vitest";
import { projectSceneToSnapshot } from "./DocumentSnapshotProjector.js";
import { EditorDocument } from "./EditorDocument.js";
import {
  computeSpritesheetCells,
  createDeleteAnimClipCommand,
  createDeleteSoundStateCommand,
  createDeleteTweenCommand,
  createPreviewState,
  createSetDefaultClipCommand,
  createSetNineSliceCommand,
  createSetSoundInitialStateCommand,
  createSetSpritesheetCommand,
  createUpsertAnimClipCommand,
  createUpsertSoundStateCommand,
  createUpsertTweenCommand,
  parseFramesSpec,
  stepPreviewState,
} from "./object-editor.js";
import { findSerializedNode } from "./scene-commands.js";

const TEX_HERO = "3f0c4d2e-1111-4a2b-8c3d-000000000001";
const SCENE_MAIN = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";

function makeDoc(): EditorDocument {
  const manifest = parseProjectManifest({
    formatVersion: 1,
    name: "Object Editor Test",
    seed: 1,
    entrySceneId: SCENE_MAIN,
    settings: {
      tickRate: 60,
      viewport: { width: 800, height: 600, scaleMode: "letterbox", pixelArt: true },
      physics: { adapter: "none" },
    },
    assets: {
      [TEX_HERO]: { key: "textures.hero", type: "texture", path: "art/hero.png" },
    },
    scenes: {
      [SCENE_MAIN]: { key: "scenes.main", path: "scenes/main.u3scene.json" },
    },
    scripts: {},
  });

  const scene = parseSceneDocument({
    formatVersion: 1,
    id: SCENE_MAIN,
    name: "Main",
    root: {
      id: "root",
      type: "Scene",
      children: [
        { id: "hero", type: "EntitySprite", name: "Hero", assetId: TEX_HERO },
        { id: "bgm", type: "SoundComplex", name: "BossBGM", busId: "music" },
        { id: "logic", type: "CoreSys", name: "Logic" },
      ],
    },
  });

  return new EditorDocument({
    projectDir: "/proj",
    manifestPath: "/proj/game.u3proj",
    manifest,
    scenes: { [SCENE_MAIN]: scene },
    activeSceneId: SCENE_MAIN,
    dirtyManifest: false,
    dirtySceneIds: [],
  });
}

describe("object-editor core", () => {
  it("authors spritesheet, clips, defaultClip, and projects anim.frameRect in Edit Mode with undo/redo", () => {
    const doc = makeDoc();

    doc.execute(
      createSetSpritesheetCommand(SCENE_MAIN, "hero", {
        cellWidth: 32,
        cellHeight: 32,
        margin: 0,
        spacing: 0,
      }),
    );
    doc.execute(
      createUpsertAnimClipCommand(SCENE_MAIN, "hero", {
        name: "idle",
        frames: [1, 2, 3],
        row: 0,
        fps: 8,
        mode: "loop",
      }),
    );
    doc.execute(createSetDefaultClipCommand(SCENE_MAIN, "hero", "idle"));

    const projected = projectSceneToSnapshot({
      manifest: doc.state.manifest,
      scene: doc.state.scenes[SCENE_MAIN]!,
    });
    const item = projected.snapshot.items.find((i) => i.entityId === "hero");
    expect(item?.kind === "sprite" && item.anim).toEqual({
      clip: "idle",
      frame: 1,
      frameRect: { x: 32, y: 0, w: 32, h: 32 },
    });

    // Delete clip clears defaultClip and prunes clips array
    doc.execute(createDeleteAnimClipCommand(SCENE_MAIN, "hero", "idle"));
    const afterDelete = findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "hero");
    expect(afterDelete?.clips).toBeUndefined();
    expect(afterDelete?.defaultClip).toBeUndefined();

    // Undo restores clip & defaultClip
    doc.undo();
    const afterUndo = findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "hero");
    expect(afterUndo?.clips?.length).toBe(1);
    expect(afterUndo?.defaultClip).toBe("idle");
  });

  it("authors nine-slice and tweens with validation and undo/redo", () => {
    const doc = makeDoc();

    doc.execute(
      createSetNineSliceCommand(SCENE_MAIN, "hero", {
        left: 8,
        right: 8,
        top: 8,
        bottom: 8,
        width: 128,
        height: 64,
      }),
    );
    expect(findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "hero")?.nineSlice?.width).toBe(
      128,
    );

    expect(() =>
      createSetNineSliceCommand(SCENE_MAIN, "hero", {
        left: -1,
        right: 8,
        top: 8,
        bottom: 8,
        width: 64,
        height: 64,
      }),
    ).toThrow(RangeError);

    expect(() =>
      doc.execute(
        createSetNineSliceCommand(SCENE_MAIN, "logic", {
          left: 4,
          right: 4,
          top: 4,
          bottom: 4,
          width: 32,
          height: 32,
        }),
      ),
    ).toThrow();

    doc.execute(
      createUpsertTweenCommand(SCENE_MAIN, "hero", {
        id: "bob",
        property: "y",
        to: 120,
        durationTicks: 30,
        easing: "easeInOut",
        loop: "pingPong",
      }),
    );
    expect(findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "hero")?.tweens?.length).toBe(1);

    doc.execute(createDeleteTweenCommand(SCENE_MAIN, "hero", "bob"));
    expect(findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "hero")?.tweens).toBeUndefined();

    doc.undo();
    expect(findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "hero")?.tweens?.[0]?.id).toBe(
      "bob",
    );
  });

  it("steps animation preview deterministically and computes spritesheet cell grid", () => {
    const sheet = { cellWidth: 16, cellHeight: 16, margin: 2, spacing: 2 };
    const cells = computeSpritesheetCells(sheet, 40, 22);
    // Width 40 with margin 2, cell 16, spacing 2 -> col 0 at x=2..18, col 1 at x=20..36 (2 cols), 1 row
    expect(cells.length).toBe(2);
    expect(cells[1]?.rect).toEqual({ x: 20, y: 2, w: 16, h: 16 });

    const clip = { name: "run", frames: [0, 1], row: 0, fps: 10, mode: "stopAtLast" as const };
    let state = createPreviewState(sheet, clip);
    expect(state.frameIndex).toBe(0);
    expect(state.frameRect).toEqual({ x: 2, y: 2, w: 16, h: 16 });

    state = stepPreviewState(state, sheet, clip, 0.1);
    expect(state.frameIndex).toBe(1);
    expect(state.playing).toBe(true);

    state = stepPreviewState(state, sheet, clip, 0.1);
    expect(state.frameIndex).toBe(1);
    expect(state.playing).toBe(false);
  });

  it("authors SoundComplex states and initialState with undo/redo", () => {
    const doc = makeDoc();

    doc.execute(
      createUpsertSoundStateCommand(SCENE_MAIN, "bgm", "intro", {
        assetId: "aud-intro",
        loop: false,
        onClipEnd: "loop",
      }),
    );
    doc.execute(createSetSoundInitialStateCommand(SCENE_MAIN, "bgm", "intro"));

    const afterAdd = findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "bgm");
    expect(afterAdd?.states?.intro?.onClipEnd).toBe("loop");
    expect(afterAdd?.initialState).toBe("intro");

    doc.execute(createDeleteSoundStateCommand(SCENE_MAIN, "bgm", "intro"));
    const afterDel = findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "bgm");
    expect(afterDel?.states).toBeUndefined();
    expect(afterDel?.initialState).toBeUndefined();

    doc.undo();
    const afterUndo = findSerializedNode(doc.state.scenes[SCENE_MAIN]!.root, "bgm");
    expect(afterUndo?.states?.intro?.assetId).toBe("aud-intro");
    expect(afterUndo?.initialState).toBe("intro");
  });

  it("parses comma-separated and range frame specs (0-3 -> [0,1,2,3])", () => {
    expect(parseFramesSpec("0,1,2,3")).toEqual([0, 1, 2, 3]);
    expect(parseFramesSpec("0-3")).toEqual([0, 1, 2, 3]);
    expect(parseFramesSpec("3-0")).toEqual([3, 2, 1, 0]);
    expect(parseFramesSpec("0-2, 5, 4-2")).toEqual([0, 1, 2, 5, 4, 3, 2]);
  });
});
