import { describe, expect, it } from "vitest";
import type {
  SpriteRenderItem,
  TilingSpriteRenderItem,
  ViewportConfig,
} from "@tripleu/runtime";
import {
  computeViewportLayout,
  containerToViewport,
  interpolateCamera,
  interpolateRenderItem,
  lerp,
  lerpAngle,
  lerpColor,
} from "./interpolation.js";

describe("renderer-pixi interpolation & viewport layout", () => {
  it("interpolates scalars, shortest-arc angles, and per-channel RGB colors", () => {
    expect(lerp(10, 20, 0)).toBe(10);
    expect(lerp(10, 20, 0.5)).toBe(15);
    expect(lerp(10, 20, 1)).toBe(20);

    // Shortest arc across +-PI boundary
    const midAngle = lerpAngle(Math.PI - 0.2, -Math.PI + 0.2, 0.5);
    expect(Math.abs(Math.abs(midAngle) - Math.PI)).toBeLessThan(1e-6);

    // Color lerp: red (0xff0000) -> blue (0x0000ff) at 0.5 = 0x800080
    expect(lerpColor(0xff0000, 0x0000ff, 0.5)).toBe(0x800080);
    expect(lerpColor(0x000000, 0xffffff, 0)).toBe(0x000000);
    expect(lerpColor(0x000000, 0xffffff, 1)).toBe(0xffffff);
  });

  it("interpolates camera and returns curr when prev is null", () => {
    const curr = { x: 200, y: 100, zoom: 2, rotation: 0.4 };
    expect(interpolateCamera(null, curr, 0.5)).toEqual(curr);

    const prev = { x: 100, y: 50, zoom: 1, rotation: 0 };
    const mid = interpolateCamera(prev, curr, 0.5);
    expect(mid.x).toBeCloseTo(150, 6);
    expect(mid.y).toBeCloseTo(75, 6);
    expect(mid.zoom).toBeCloseTo(1.5, 6);
    expect(mid.rotation).toBeCloseTo(0.2, 6);
  });

  it("interpolates continuous fields on sprite & tilingSprite while keeping discrete fields from curr", () => {
    const prevSprite: SpriteRenderItem = {
      kind: "sprite",
      entityId: "p1",
      space: "world",
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      skewX: 0,
      skewY: 0,
      anchorX: 0.5,
      anchorY: 0.5,
      pivotX: 0,
      pivotY: 0,
      zIndex: 1,
      alpha: 0.5,
      tint: 0x000000,
      visible: true,
      assetId: "tex_a",
    };

    const currSprite: SpriteRenderItem = {
      ...prevSprite,
      x: 100,
      y: 50,
      alpha: 1,
      tint: 0xffffff,
      assetId: "tex_b", // discrete
    };

    const out = interpolateRenderItem(prevSprite, currSprite, 0.5) as SpriteRenderItem;
    expect(out.x).toBeCloseTo(50, 6);
    expect(out.y).toBeCloseTo(25, 6);
    expect(out.alpha).toBeCloseTo(0.75, 6);
    expect(out.assetId).toBe("tex_b");

    // Skips interpolation when space changes
    const screenSprite: SpriteRenderItem = { ...currSprite, space: "screen" };
    expect(interpolateRenderItem(prevSprite, screenSprite, 0.5)).toBe(screenSprite);

    // TilingSprite tilePosition interpolation
    const prevTile: TilingSpriteRenderItem = {
      kind: "tilingSprite",
      entityId: "bg",
      space: "world",
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      skewX: 0,
      skewY: 0,
      anchorX: 0,
      anchorY: 0,
      pivotX: 0,
      pivotY: 0,
      zIndex: 0,
      alpha: 1,
      tint: 0xffffff,
      visible: true,
      assetId: "tex_bg",
      width: 640,
      height: 360,
      tilePositionX: 0,
      tilePositionY: 0,
      tileScaleX: 1,
      tileScaleY: 1,
      tileRotation: 0,
    };
    const currTile: TilingSpriteRenderItem = {
      ...prevTile,
      tilePositionX: 20,
      tilePositionY: 10,
    };
    const midTile = interpolateRenderItem(
      prevTile,
      currTile,
      0.5,
    ) as TilingSpriteRenderItem;
    expect(midTile.tilePositionX).toBeCloseTo(10, 6);
    expect(midTile.tilePositionY).toBeCloseTo(5, 6);
  });

  it("computes letterbox, stretch, and integer viewport layouts and maps pointer coordinates", () => {
    const vpLetterbox: ViewportConfig = {
      width: 640,
      height: 360,
      scaleMode: "letterbox",
      pixelArt: false,
    };
    const lb = computeViewportLayout(vpLetterbox, 1280, 900, 2);
    expect(lb.scaleX).toBe(2);
    expect(lb.scaleY).toBe(2);
    expect(lb.offsetX).toBe(0);
    expect(lb.offsetY).toBe(90);
    expect(containerToViewport(0, 90, lb)).toEqual({ x: 0, y: 0 });
    expect(containerToViewport(1280, 810, lb)).toEqual({ x: 640, y: 360 });

    const vpStretch: ViewportConfig = { ...vpLetterbox, scaleMode: "stretch" };
    const st = computeViewportLayout(vpStretch, 1280, 900);
    expect(st.scaleX).toBe(2);
    expect(st.scaleY).toBe(2.5);
    expect(st.offsetX).toBe(0);
    expect(st.offsetY).toBe(0);

    const vpInt: ViewportConfig = { ...vpLetterbox, scaleMode: "integer" };
    const itg = computeViewportLayout(vpInt, 1600, 1000);
    expect(itg.scaleX).toBe(2);
    expect(itg.offsetX).toBe(160);
    expect(itg.offsetY).toBe(140);

    expect(() => computeViewportLayout(vpLetterbox, 0, 720)).toThrow(RangeError);
    expect(() => computeViewportLayout(vpLetterbox, 1280, -10)).toThrow(RangeError);
  });
});
