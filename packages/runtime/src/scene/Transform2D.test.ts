import { describe, expect, it } from "vitest";
import { Entity } from "./Entity.js";
import {
  composeLocalMatrix,
  decomposeMatrix2D,
  multiplyMatrix2D,
} from "./Transform2D.js";

describe("Transform2D & world matrix composition", () => {
  it("composes nested translation, 90deg clockwise rotation (+Y down), and scale", () => {
    const parent = new Entity("parent", "Parent", {
      x: 100,
      y: 50,
      rotation: Math.PI / 2,
      scaleX: 2,
      scaleY: 2,
    });
    const child = new Entity("child", "Child", { x: 10, y: 0 });
    parent.addChild(child);

    const w = child.getWorldTransform();
    // (10, 0) scaled by 2 = (20, 0), rotated +90deg CW in +Y down => (0, 20), + (100, 50) = (100, 70)
    expect(w.x).toBeCloseTo(100);
    expect(w.y).toBeCloseTo(70);
    expect(w.rotation).toBeCloseTo(Math.PI / 2);
    expect(w.scaleX).toBeCloseTo(2);
    expect(w.scaleY).toBeCloseTo(2);
  });

  it("applies pivot and skew accurately via Matrix2D", () => {
    const entity = new Entity("e", "E", {
      x: 50,
      y: 50,
      pivotX: 10,
      pivotY: 0,
      skewX: 0.25,
      skewY: 0.1,
    });

    const m = entity.getWorldMatrix();
    const expected = composeLocalMatrix(entity.transform);
    expect(m).toEqual(expected);

    const w = entity.getWorldTransform();
    const recomposed = composeLocalMatrix({
      x: w.x,
      y: w.y,
      rotation: w.rotation,
      scaleX: w.scaleX,
      scaleY: w.scaleY,
      skewX: w.skewX,
      skewY: w.skewY,
      anchorX: 0.5,
      anchorY: 0.5,
      pivotX: 0,
      pivotY: 0,
    });
    expect(recomposed.a).toBeCloseTo(m.a);
    expect(recomposed.b).toBeCloseTo(m.b);
    expect(recomposed.c).toBeCloseTo(m.c);
    expect(recomposed.d).toBeCloseTo(m.d);
    expect(recomposed.tx).toBeCloseTo(m.tx);
    expect(recomposed.ty).toBeCloseTo(m.ty);
  });

  it("invalidates descendant cached world transforms when parent mutates", () => {
    const parent = new Entity("p", "P", { x: 10, y: 20 });
    const child = new Entity("c", "C", { x: 5, y: 5 });
    parent.addChild(child);

    expect(child.getWorldTransform().x).toBeCloseTo(15);
    parent.transform.x = 100;
    expect(child.getWorldTransform().x).toBeCloseTo(105);

    const m = multiplyMatrix2D(parent.getWorldMatrix(), composeLocalMatrix(child.transform));
    expect(decomposeMatrix2D(m).x).toBeCloseTo(105);
  });
});
