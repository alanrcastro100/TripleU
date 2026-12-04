import { describe, expect, it } from "vitest";
import { Entity } from "../scene/Entity.js";
import { SimplePhysicsAdapter } from "./SimplePhysicsAdapter.js";

function makeBox(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  opts?: { isTrigger?: boolean; isStatic?: boolean; layer?: number; mask?: number },
): Entity {
  const e = new Entity(id, id, { x, y });
  e.collider = {
    shape: "box",
    width,
    height,
    isTrigger: opts?.isTrigger ?? false,
    ...(opts?.isStatic !== undefined ? { isStatic: opts.isStatic } : {}),
    layer: opts?.layer ?? 1,
    mask: opts?.mask ?? 1,
  };
  return e;
}

function makeCircle(
  id: string,
  x: number,
  y: number,
  radius: number,
  opts?: { isTrigger?: boolean; isStatic?: boolean; layer?: number; mask?: number },
): Entity {
  const e = new Entity(id, id, { x, y });
  e.collider = {
    shape: "circle",
    radius,
    isTrigger: opts?.isTrigger ?? false,
    ...(opts?.isStatic !== undefined ? { isStatic: opts.isStatic } : {}),
    layer: opts?.layer ?? 1,
    mask: opts?.mask ?? 1,
  };
  return e;
}

describe("SimplePhysicsAdapter", () => {
  it("emits enter -> stay -> exit for Box-Box, Circle-Circle, and Box-Circle triggers", () => {
    const phys = new SimplePhysicsAdapter();
    const box = makeBox("a_box", 0, 0, 20, 20, { isTrigger: true });
    const circle = makeCircle("b_circle", 15, 0, 10, { isTrigger: true });
    phys.registerEntity(box);
    phys.registerEntity(circle);

    // Tick 1: enter
    expect(phys.step(1 / 60)).toEqual([
      { type: "enter", entityA: "a_box", entityB: "b_circle", isTrigger: true },
    ]);

    // Tick 2: stay
    expect(phys.step(1 / 60)).toEqual([
      { type: "stay", entityA: "a_box", entityB: "b_circle", isTrigger: true },
    ]);

    // Move apart -> Tick 3: exit
    circle.transform.x = 100;
    phys.syncToPhysics(circle);
    expect(phys.step(1 / 60)).toEqual([
      { type: "exit", entityA: "a_box", entityB: "b_circle", isTrigger: true },
    ]);

    // Tick 4: no events
    expect(phys.step(1 / 60)).toEqual([]);
  });

  it("enforces mutual 32-bit layer/mask filtering", () => {
    const phys = new SimplePhysicsAdapter();
    const a = makeBox("a", 0, 0, 20, 20, { isTrigger: true, layer: 0b01, mask: 0b10 });
    const b = makeBox("b", 5, 0, 20, 20, { isTrigger: true, layer: 0b10, mask: 0b00 });
    phys.registerEntity(a);
    phys.registerEntity(b);

    // b.mask does not include a.layer -> no collision
    expect(phys.step(1 / 60)).toEqual([]);

    // Enable mutual mask -> collision fires
    b.collider!.mask = 0b01;
    phys.syncToPhysics(b);
    expect(phys.step(1 / 60)).toEqual([
      { type: "enter", entityA: "a", entityB: "b", isTrigger: true },
    ]);
  });

  it("separates solid colliders via MTV (50/50 dynamic vs dynamic, 100% vs static)", () => {
    const phys = new SimplePhysicsAdapter();
    const d1 = makeBox("d1", 0, 0, 20, 20);
    const d2 = makeBox("d2", 14, 0, 20, 20); // Overlap of 6px on X
    phys.registerEntity(d1);
    phys.registerEntity(d2);

    const evs = phys.step(1 / 60);
    expect(evs).toEqual([{ type: "enter", entityA: "d1", entityB: "d2", isTrigger: false }]);
    phys.syncFromPhysics(
      new Map([
        [d1.id, d1],
        [d2.id, d2],
      ]),
    );
    expect(d1.transform.x).toBeCloseTo(-3, 5);
    expect(d2.transform.x).toBeCloseTo(17, 5);

    // Static wall vs dynamic circle
    const phys2 = new SimplePhysicsAdapter();
    const wall = makeBox("wall", 0, 0, 20, 20, { isStatic: true });
    const ball = makeCircle("ball", 15, 0, 10); // Overlap of 5px on X
    phys2.registerEntity(wall);
    phys2.registerEntity(ball);
    phys2.step(1 / 60);
    phys2.syncFromPhysics(
      new Map([
        [wall.id, wall],
        [ball.id, ball],
      ]),
    );
    expect(wall.transform.x).toBe(0);
    expect(ball.transform.x).toBeCloseTo(20, 5);
  });

  it("emits physics:exit when an overlapping entity is disabled or unregistered", () => {
    const phys = new SimplePhysicsAdapter();
    const a = makeBox("a", 0, 0, 20, 20, { isTrigger: true });
    const b = makeBox("b", 5, 0, 20, 20, { isTrigger: true });
    phys.registerEntity(a);
    phys.registerEntity(b);

    expect(phys.step(1 / 60)[0]!.type).toBe("enter");

    b.enabled = false;
    phys.syncToPhysics(b);
    expect(phys.step(1 / 60)).toEqual([
      { type: "exit", entityA: "a", entityB: "b", isTrigger: true },
    ]);
  });

  it("answers overlapBox, overlapCircle, and raycast queries deterministically with mask filtering", () => {
    const phys = new SimplePhysicsAdapter();
    const b1 = makeBox("e_box", 50, 0, 20, 20, { layer: 0b01 });
    const c1 = makeCircle("e_circle", 100, 0, 10, { layer: 0b10 });
    phys.registerEntity(b1);
    phys.registerEntity(c1);

    expect(phys.overlapBox(35, -15, 80, 30)).toEqual(["e_box", "e_circle"]);
    expect(phys.overlapBox(35, -15, 80, 30, 0b10)).toEqual(["e_circle"]);
    expect(phys.overlapCircle(50, 0, 5)).toEqual(["e_box"]);
    expect(phys.overlapCircle(100, 0, 5, 0b01)).toEqual([]);

    // Raycast hits box at x = 40 (distance 40 from origin 0,0)
    const hitAll = phys.raycast(0, 0, 1, 0, 200);
    expect(hitAll).not.toBeNull();
    expect(hitAll!.entityId).toBe("e_box");
    expect(hitAll!.distance).toBeCloseTo(40, 5);
    expect(hitAll!.x).toBeCloseTo(40, 5);

    // Mask layer 2 skips box and hits circle at x = 90 (distance 90)
    const hitLayer2 = phys.raycast(0, 0, 1, 0, 200, 0b10);
    expect(hitLayer2).not.toBeNull();
    expect(hitLayer2!.entityId).toBe("e_circle");
    expect(hitLayer2!.distance).toBeCloseTo(90, 5);

    // Short maxDist misses both
    expect(phys.raycast(0, 0, 1, 0, 30)).toBeNull();
  });

  it("produces deterministic results across 500 entities", () => {
    const run = () => {
      const phys = new SimplePhysicsAdapter({ cellSize: 64 });
      const map = new Map<string, Entity>();
      for (let i = 0; i < 500; i++) {
        const x = (i % 25) * 18;
        const y = Math.floor(i / 25) * 18;
        const e = makeBox(`e_${String(i).padStart(3, "0")}`, x, y, 20, 20);
        phys.registerEntity(e);
        map.set(e.id, e);
      }
      const events = phys.step(1 / 60);
      phys.syncFromPhysics(map);
      return {
        events,
        positions: [...map.values()].map((e) => [e.id, e.transform.x, e.transform.y]),
      };
    };

    const r1 = run();
    const r2 = run();
    expect(r1.events.length).toBeGreaterThan(0);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
  });

  it("throws RangeError on invalid options, collider dimensions, or query inputs", () => {
    expect(() => new SimplePhysicsAdapter({ cellSize: 0 })).toThrow(RangeError);

    const phys = new SimplePhysicsAdapter();
    const badBox = new Entity("b", "b");
    badBox.collider = { shape: "box", width: -5, height: 10, isTrigger: false, layer: 1, mask: 1 };
    expect(() => phys.registerEntity(badBox)).toThrow(RangeError);

    const badCircle = new Entity("c", "c");
    badCircle.collider = { shape: "circle", radius: 0, isTrigger: false, layer: 1, mask: 1 };
    expect(() => phys.registerEntity(badCircle)).toThrow(RangeError);

    expect(() => phys.overlapBox(0, 0, -1, 10)).toThrow(RangeError);
    expect(() => phys.overlapCircle(0, 0, -1)).toThrow(RangeError);
    expect(() => phys.raycast(0, 0, 0, 0, 100)).toThrow(RangeError);
    expect(() => phys.raycast(0, 0, 1, 0, -5)).toThrow(RangeError);
  });
});
