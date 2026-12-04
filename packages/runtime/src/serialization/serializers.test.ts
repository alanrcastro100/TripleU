import { describe, expect, it } from "vitest";
import { EventBus } from "../core/EventBus.js";
import { TimerManager } from "../core/TimerManager.js";
import { InputManager } from "../input/InputManager.js";
import { Entity } from "../scene/Entity.js";
import { EntityText } from "../scene/EntityText.js";
import { EntityTilingSprite } from "../scene/EntityTilingSprite.js";
import { Scene } from "../scene/Scene.js";
import { ScriptHost } from "../scripting/ScriptHost.js";
import { MissingAssetError, SchemaValidationError } from "./errors.js";
import {
  buildSceneFromDocument,
  parseProjectManifest,
  parseSceneDocument,
} from "./serializers.js";

const validProj = {
  formatVersion: 1,
  name: "Demo",
  seed: 42,
  entrySceneId: "scene-1",
  settings: {
    tickRate: 60,
    maxCatchUpTicks: 5,
    viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
    physics: { adapter: "simple" },
  },
  assets: {
    "tex-1": { key: "textures.bg", type: "texture", path: "bg.png" },
    "font-1": { key: "fonts.hud", type: "bitmapFont", path: "hud.fnt" },
  },
  scenes: { "scene-1": { key: "scenes.main", path: "main.u3scene.json" } },
  scripts: {},
};

describe("serializers", () => {
  it("parses valid .u3proj and throws SchemaValidationError with exact jsonPath on errors", () => {
    const manifest = parseProjectManifest(validProj);
    expect(manifest.name).toBe("Demo");

    expect(() =>
      parseProjectManifest({ ...validProj, formatVersion: 2 }),
    ).toThrow(SchemaValidationError);

    try {
      parseProjectManifest({
        ...validProj,
        settings: { ...validProj.settings, tickRate: 999 },
      });
      expect.fail("should throw");
    } catch (err) {
      expect(err).toBeInstanceOf(SchemaValidationError);
      expect((err as SchemaValidationError).jsonPath).toBe("$.settings.tickRate");
    }
  });

  it("instantiates EntityTilingSprite and EntityText and validates asset references", () => {
    const manifest = parseProjectManifest(validProj);
    const doc = parseSceneDocument({
      formatVersion: 1,
      id: "scene-1",
      name: "Main",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "bg",
            type: "EntityTilingSprite",
            assetId: "tex-1",
            width: 1280,
            height: 720,
            tilePositionX: 12,
          },
          {
            id: "label",
            type: "EntityText",
            text: "SCORE",
            mode: "bitmap",
            fontAssetId: "font-1",
            style: { fontSize: 16, fill: 0xffffff },
          },
        ],
      },
    });

    const dummyScene = new Scene("dummy");
    const host = new ScriptHost({
      projectSeed: 42,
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
        current: dummyScene,
        findById: () => null,
        findByName: () => null,
        spawn: (f) => f("dyn_1"),
        instantiate: () => new Entity("dyn_inst"),
        destroy: () => {},
        loadScene: () => {},
      },
      physicsApi: { overlapBox: () => [], overlapCircle: () => [], raycast: () => null },
      storageApi: { get: async () => null, set: async () => {}, remove: async () => {} },
      platformApi: { kind: "headless", setFullscreen: () => {}, requestQuit: () => {} },
    });

    const scene = buildSceneFromDocument(doc, { manifest, scriptHost: host });
    const bg = scene.findById("bg");
    const label = scene.findById("label");
    expect(bg).toBeInstanceOf(EntityTilingSprite);
    expect(label).toBeInstanceOf(EntityText);

    const badDoc = parseSceneDocument({
      formatVersion: 1,
      id: "scene-1",
      name: "Bad",
      root: {
        id: "root",
        type: "Scene",
        children: [{ id: "s", type: "EntitySprite", assetId: "missing-uuid" }],
      },
    });

    expect(() =>
      buildSceneFromDocument(badDoc, { manifest, scriptHost: host }),
    ).toThrow(MissingAssetError);
  });
});
