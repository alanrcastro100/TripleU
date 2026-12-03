import { describe, expect, it } from "vitest";
import { Camera } from "./Camera.js";
import { Entity } from "./Entity.js";
import { EntitySprite } from "./EntitySprite.js";
import { EntityText } from "./EntityText.js";
import { EntityTilingSprite } from "./EntityTilingSprite.js";
import { HierarchyCycleError, Node } from "./Node.js";
import { Scene } from "./Scene.js";

describe("Node & Scene hierarchy", () => {
  it("maintains parent/child links and detaches on reparenting", () => {
    const a = new Node("a");
    const b = new Node("b");
    const c = new Node("c");

    a.addChild(c);
    expect(c.parent).toBe(a);
    expect(a.children).toEqual([c]);

    b.addChild(c);
    expect(c.parent).toBe(b);
    expect(a.children).toEqual([]);
    expect(b.children).toEqual([c]);
  });

  it("throws HierarchyCycleError on self-parenting or ancestor cycles", () => {
    const a = new Node("a");
    const b = new Node("b");
    a.addChild(b);

    expect(() => a.addChild(a)).toThrow(HierarchyCycleError);
    expect(() => b.addChild(a)).toThrow(HierarchyCycleError);
  });

  it("traverses pre-order DFS in insertion order and skips disabled subtrees", () => {
    const root = new Scene("root");
    const a = new Node("a");
    const a1 = new Node("a1");
    const b = new Node("b");
    const b1 = new Node("b1");

    a.addChild(a1);
    b.addChild(b1);
    root.addChild(a);
    root.addChild(b);
    a.enabled = false;

    const activeIds: string[] = [];
    root.traversePreOrder((n) => activeIds.push(n.id));
    expect(activeIds).toEqual(["root", "b", "b1"]);

    const allIds: string[] = [];
    root.traversePreOrder((n) => allIds.push(n.id), true);
    expect(allIds).toEqual(["root", "a", "a1", "b", "b1"]);
  });

  it("inherits RenderSpace from nearest Entity ancestor and resolves active Camera", () => {
    const scene = new Scene("root");
    const hud = new Entity("hud");
    hud.space = "screen";
    const portrait = new EntitySprite("portrait", "Portrait", "asset_1");
    hud.addChild(portrait);
    scene.addChild(hud);

    const worldObj = new Entity("world_obj");
    scene.addChild(worldObj);

    expect(portrait.getResolvedSpace()).toBe("screen");
    expect(worldObj.getResolvedSpace()).toBe("world");

    const cam1 = new Camera("cam1", "Cam1", 1);
    cam1.active = false;
    const cam2 = new Camera("cam2", "Cam2", 2);
    scene.addChild(cam1);
    scene.addChild(cam2);

    expect(scene.getActiveCamera()).toBe(cam2);
  });

  it("validates EntitySprite, EntityTilingSprite, EntityText, and Camera bounds", () => {
    expect(() => new Camera("c", "C", 0)).toThrow(RangeError);
    expect(() => new EntityTilingSprite("t", "T", "a", 0, 10)).toThrow(RangeError);

    const sprite = new EntitySprite("s", "S", "a");
    expect(() => {
      sprite.alpha = 1.5;
    }).toThrow(RangeError);

    const text = new EntityText("txt", "Score", "100", "bitmap", { fontSize: 24, fill: 0xffffff }, "font_uuid");
    expect(text.mode).toBe("bitmap");
    expect(text.fontAssetId).toBe("font_uuid");
    expect(() => {
      text.alpha = -0.1;
    }).toThrow(RangeError);
  });
});
