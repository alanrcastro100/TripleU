import { describe, expect, it } from "vitest";
import { Camera } from "../scene/Camera.js";
import { Entity } from "../scene/Entity.js";
import { EntitySprite } from "../scene/EntitySprite.js";
import { EntityText } from "../scene/EntityText.js";
import { EntityTilingSprite } from "../scene/EntityTilingSprite.js";
import { Scene } from "../scene/Scene.js";
import { MissingAssetError } from "../serialization/errors.js";
import { SnapshotBuilder } from "./SnapshotBuilder.js";

const viewport = {
  width: 1280,
  height: 720,
  scaleMode: "letterbox" as const,
  pixelArt: false,
};

describe("SnapshotBuilder", () => {
  it("emits sprite, tilingSprite, and text items sorted by space -> zIndex -> DFS order", () => {
    const scene = new Scene("root");

    const uiText = new EntityText("hud_score", "Score", "42", "standard", {
      fontSize: 20,
      fill: 0xffffff,
    });
    uiText.space = "screen";
    uiText.zIndex = 0;

    const bg = new EntityTilingSprite("bg", "BG", "tex_bg", 1280, 720);
    bg.zIndex = -5;

    const s1 = new EntitySprite("s1", "S1", "tex_1", { x: 10, y: 20 });
    s1.zIndex = 10;

    const s2 = new EntitySprite("s2", "S2", "tex_2", { x: 30, y: 40 });
    s2.zIndex = 10;

    scene.addChild(uiText);
    scene.addChild(s1);
    scene.addChild(bg);
    scene.addChild(s2);

    const builder = new SnapshotBuilder(viewport);
    const snap = builder.build(scene, 7);

    expect(snap.tick).toBe(7);
    expect(snap.items.map((i) => `${i.entityId}:${i.kind}`)).toEqual([
      "bg:tilingSprite",
      "s1:sprite",
      "s2:sprite",
      "hud_score:text",
    ]);

    // Mutating transform after build does not mutate snapshot
    s1.transform.x = 999;
    expect(snap.items[1]?.x).toBe(10);
  });

  it("culls disabled, hidden (including children), and pendingDestroy nodes", () => {
    const scene = new Scene("root");
    const hiddenParent = new Entity("hidden");
    hiddenParent.visible = false;
    const childSprite = new EntitySprite("child", "Child", "tex_1");
    hiddenParent.addChild(childSprite);

    const disabledSprite = new EntitySprite("disabled", "Dis", "tex_1");
    disabledSprite.enabled = false;

    const doomedSprite = new EntitySprite("doomed", "Doomed", "tex_1");
    doomedSprite._markPendingDestroy();

    const alive = new EntitySprite("alive", "Alive", "tex_1");

    scene.addChild(hiddenParent);
    scene.addChild(disabledSprite);
    scene.addChild(doomedSprite);
    scene.addChild(alive);

    const snap = new SnapshotBuilder(viewport).build(scene, 0);
    expect(snap.items.map((i) => i.entityId)).toEqual(["alive"]);
  });

  it("resolves active camera and falls back to viewport center", () => {
    const scene = new Scene("root");
    const builder = new SnapshotBuilder(viewport);

    expect(builder.build(scene, 0).camera).toEqual({
      x: 640,
      y: 360,
      zoom: 1,
      rotation: 0,
    });

    const cam = new Camera("cam", "Main", 2, { x: 200, y: 150, rotation: 0.5 });
    scene.addChild(cam);
    expect(builder.build(scene, 1).camera).toEqual({
      x: 200,
      y: 150,
      zoom: 2,
      rotation: 0.5,
    });
  });

  it("throws MissingAssetError on empty sprite assetId or bitmap text without fontAssetId", () => {
    const scene = new Scene("root");
    scene.addChild(new EntitySprite("bad", "Bad", ""));
    const builder = new SnapshotBuilder(viewport);
    expect(() => builder.build(scene, 0)).toThrow(MissingAssetError);

    const scene2 = new Scene("root2");
    scene2.addChild(new EntityText("bad_txt", "BadTxt", "Hi", "bitmap"));
    expect(() => builder.build(scene2, 0)).toThrow(MissingAssetError);
  });
});
