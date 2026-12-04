import { describe, expect, it } from "vitest";
import {
  Entity,
  EventBus,
  HeadlessPlatformAdapter,
  HierarchyCycleError,
  InputManager,
  MemoryStorageAdapter,
  Scene,
  ScriptHost,
  SnapshotBuilder,
  TimerManager,
  buildSceneFromDocument,
  parseProjectManifest,
  parseSceneDocument,
} from "@tripleu/runtime";
import {
  MISSING_TEXTURE_ASSET_ID,
  projectSceneToSnapshot,
} from "./DocumentSnapshotProjector.js";
import { EditorDocument } from "./EditorDocument.js";
import {
  createAddNodeCommand,
  createDeleteNodeCommand,
  createReparentNodeCommand,
  createUpdateTransformCommand,
  findSerializedNode,
  snapValue,
} from "./scene-commands.js";

describe("DocumentSnapshotProjector & scene-commands", () => {
  it("matches @tripleu/runtime SnapshotBuilder transforms and ordering, and falls back on missing assets", () => {
    const manifest = parseProjectManifest({
      formatVersion: 1,
      name: "Proj",
      seed: 1,
      entrySceneId: "sc1",
      settings: {
        tickRate: 60,
        viewport: { width: 800, height: 600, scaleMode: "letterbox", pixelArt: false },
        physics: { adapter: "none" },
      },
      assets: {
        tex_1: { key: "textures.hero", type: "texture", path: "hero.png" },
      },
      scenes: { sc1: { key: "scenes.main", path: "main.u3scene.json" } },
      scripts: {},
    });

    const sceneDoc = parseSceneDocument({
      formatVersion: 1,
      id: "sc1",
      name: "Main",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "parent",
            type: "Entity",
            transform: { x: 100, y: 50, scaleX: 2, scaleY: 2 },
            children: [
              {
                id: "child_sprite",
                type: "EntitySprite",
                assetId: "tex_1",
                zIndex: 5,
                transform: { x: 10, y: 20 },
              },
            ],
          },
          {
            id: "hud",
            type: "EntityText",
            space: "screen",
            text: "HUD",
            transform: { x: 12, y: 12 },
          },
        ],
      },
    });

    const scriptHost = new ScriptHost({
      projectSeed: 1,
      eventBus: new EventBus(),
      timerManager: new TimerManager(),
      inputApi: new InputManager(),
      audioApi: {
        play: () => null,
        stop: () => {},
        transition: () => {},
        setBusVolume: () => {},
        setBusMute: () => {},
      },
      sceneApi: {
        current: new Scene("empty"),
        findById: () => null,
        findByName: () => null,
        spawn: (f) => f("dyn_1"),
        instantiate: () => new Entity("dyn_inst"),
        destroy: () => {},
        loadScene: () => {},
      },
      physicsApi: {
        overlapBox: () => [],
        overlapCircle: () => [],
        raycast: () => null,
      },
      storageApi: new MemoryStorageAdapter(),
      platformApi: new HeadlessPlatformAdapter(),
    });

    const runtimeScene = buildSceneFromDocument(sceneDoc, { manifest, scriptHost });
    const runtimeSnap = new SnapshotBuilder(manifest.settings.viewport).build(runtimeScene, 0);
    const projected = projectSceneToSnapshot({ manifest, scene: sceneDoc });

    expect(projected.missingAssetNodeIds).toEqual([]);
    expect(JSON.stringify(projected.snapshot)).toBe(JSON.stringify(runtimeSnap));

    // Broken asset UUID falls back to MISSING_TEXTURE_ASSET_ID without throwing
    const brokenManifest = { ...manifest, assets: {} };
    const brokenProj = projectSceneToSnapshot({ manifest: brokenManifest, scene: sceneDoc });
    expect(brokenProj.missingAssetNodeIds).toEqual(["child_sprite"]);
    const item = brokenProj.snapshot.items.find((i) => i.entityId === "child_sprite");
    expect(item && item.kind === "sprite" ? item.assetId : null).toBe(MISSING_TEXTURE_ASSET_ID);
  });

  it("supports undoable add/transform/reparent/delete commands and guards root/cycles", () => {
    const manifest = parseProjectManifest({
      formatVersion: 1,
      name: "CmdTest",
      seed: 1,
      entrySceneId: "sc1",
      settings: {
        tickRate: 60,
        viewport: { width: 800, height: 600, scaleMode: "letterbox", pixelArt: false },
        physics: { adapter: "none" },
      },
      assets: {},
      scenes: { sc1: { key: "scenes.main", path: "main.u3scene.json" } },
      scripts: {},
    });
    const scene = parseSceneDocument({
      formatVersion: 1,
      id: "sc1",
      name: "Main",
      root: { id: "root", type: "Scene", children: [] },
    });

    const doc = new EditorDocument({
      projectDir: "/p",
      manifestPath: "/p/project.u3proj",
      manifest,
      scenes: { sc1: scene },
      activeSceneId: "sc1",
      dirtyManifest: false,
      dirtySceneIds: [],
    });

    doc.execute(createAddNodeCommand("sc1", "root", { id: "a", type: "Entity" }));
    doc.execute(createAddNodeCommand("sc1", "a", { id: "b", type: "Entity" }));
    doc.execute(createUpdateTransformCommand("sc1", "b", { x: 42, y: 18 }));

    expect(findSerializedNode(doc.state.scenes.sc1!.root, "b")?.transform?.x).toBe(42);
    expect(() => doc.execute(createReparentNodeCommand("sc1", "a", "b"))).toThrow(
      HierarchyCycleError,
    );
    expect(() => doc.execute(createDeleteNodeCommand("sc1", "root"))).toThrow();

    doc.execute(createReparentNodeCommand("sc1", "b", "root"));
    expect(doc.state.scenes.sc1!.root.children?.map((c) => c.id)).toEqual(["a", "b"]);

    doc.undo();
    expect(doc.state.scenes.sc1!.root.children?.map((c) => c.id)).toEqual(["a"]);

    expect(snapValue(23, 16)).toBe(16);
    expect(snapValue(25, 16)).toBe(32);
    expect(snapValue(-25, 16)).toBe(-32);
    expect(() => snapValue(10, 0)).toThrow(RangeError);
  });
});
