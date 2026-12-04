import { describe, expect, it } from "vitest";
import { SnapshotBuilder } from "../render/SnapshotBuilder.js";
import { EventBus } from "../core/EventBus.js";
import { TimerManager } from "../core/TimerManager.js";
import { InputManager } from "../input/InputManager.js";
import { HeadlessPlatformAdapter, MemoryStorageAdapter } from "../platform/adapters.js";
import { ScriptHost } from "../scripting/ScriptHost.js";
import {
  buildSceneFromDocument,
  parseProjectManifest,
  parseSceneDocument,
} from "../serialization/serializers.js";
import { CoreSys } from "./CoreSys.js";
import { CoreSysGrid } from "./CoreSysGrid.js";
import { CoreSysGridSeq } from "./CoreSysGridSeq.js";
import { Entity } from "./Entity.js";
import { EntitySprite } from "./EntitySprite.js";
import { Scene } from "./Scene.js";

describe("CoreSysGrid & CoreSysGridSeq", () => {
  it("maps cellToWorld (center & topLeft) and worldToCell with offset and non-square cells", () => {
    const grid = new CoreSysGrid("g1", "MainGrid", {
      offsetX: 100,
      offsetY: 50,
      cellWidth: 40,
      cellHeight: 20,
      cols: 5,
      rows: 4,
    });

    expect(grid.totalCells).toBe(20);
    expect(grid.cellToWorld({ col: 2, row: 3 }, "topLeft")).toEqual({ x: 180, y: 110 });
    expect(grid.cellToWorld({ col: 2, row: 3 }, "center")).toEqual({ x: 200, y: 120 });
    expect(grid.cellToWorld({ col: 2, row: 3 })).toEqual({ x: 200, y: 120 });

    // Round-trip every cell
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const pt = grid.cellToWorld({ col: c, row: r }, "center");
        expect(grid.worldToCell(pt.x, pt.y)).toEqual({ col: c, row: r });
      }
    }

    // Out-of-bounds world coordinate maps to negative cell
    expect(grid.worldToCell(99, 49)).toEqual({ col: -1, row: -1 });
  });

  it("checks inBounds accurately for corners, edges, negatives, and floats", () => {
    const grid = new CoreSysGrid("g1", undefined, {
      cellWidth: 32,
      cellHeight: 32,
      cols: 3,
      rows: 2,
    });

    expect(grid.inBounds({ col: 0, row: 0 })).toBe(true);
    expect(grid.inBounds({ col: 2, row: 1 })).toBe(true);
    expect(grid.inBounds({ col: -1, row: 0 })).toBe(false);
    expect(grid.inBounds({ col: 3, row: 0 })).toBe(false);
    expect(grid.inBounds({ col: 0, row: 2 })).toBe(false);
    expect(grid.inBounds({ col: 1.5, row: 0 })).toBe(false);
  });

  it("returns clockwise neighbors (4-way and 8-way) clipped to grid bounds", () => {
    const grid = new CoreSysGrid("g1", undefined, {
      cellWidth: 16,
      cellHeight: 16,
      cols: 3,
      rows: 3,
    });

    // Center cell (1,1): N, E, S, W
    expect(grid.neighbors({ col: 1, row: 1 })).toEqual([
      { col: 1, row: 0 },
      { col: 2, row: 1 },
      { col: 1, row: 2 },
      { col: 0, row: 1 },
    ]);

    // Center cell 8-way: N, NE, E, SE, S, SW, W, NW
    expect(grid.neighbors({ col: 1, row: 1 }, true)).toEqual([
      { col: 1, row: 0 },
      { col: 2, row: 0 },
      { col: 2, row: 1 },
      { col: 2, row: 2 },
      { col: 1, row: 2 },
      { col: 0, row: 2 },
      { col: 0, row: 1 },
      { col: 0, row: 0 },
    ]);

    // Top-left corner (0,0) clipped
    expect(grid.neighbors({ col: 0, row: 0 })).toEqual([
      { col: 1, row: 0 },
      { col: 0, row: 1 },
    ]);
    expect(grid.neighbors({ col: 0, row: 0 }, true)).toEqual([
      { col: 1, row: 0 },
      { col: 1, row: 1 },
      { col: 0, row: 1 },
    ]);
  });

  it("maintains exact bijection in CoreSysGridSeq for horizontal and vertical orientations", () => {
    const horiz = new CoreSysGridSeq("gh", undefined, {
      cellWidth: 32,
      cellHeight: 32,
      cols: 4,
      rows: 3,
      orientation: "horizontal",
    });

    expect(horiz.indexToCell(5)).toEqual({ col: 1, row: 1 });
    expect(horiz.cellToIndex({ col: 1, row: 1 })).toBe(5);
    for (let i = 0; i < horiz.totalCells; i++) {
      expect(horiz.cellToIndex(horiz.indexToCell(i))).toBe(i);
    }

    const vert = new CoreSysGridSeq("gv", undefined, {
      cellWidth: 32,
      cellHeight: 32,
      cols: 4,
      rows: 3,
      orientation: "vertical",
    });

    expect(vert.indexToCell(4)).toEqual({ col: 1, row: 1 });
    expect(vert.cellToIndex({ col: 1, row: 1 })).toBe(4);
    for (let i = 0; i < vert.totalCells; i++) {
      expect(vert.cellToIndex(vert.indexToCell(i))).toBe(i);
    }
  });

  it("is ignored by SnapshotBuilder while still traversing Entity children", () => {
    const scene = new Scene("root", "Root");
    const grid = new CoreSysGrid("grid", "Grid", {
      cellWidth: 32,
      cellHeight: 32,
      cols: 4,
      rows: 4,
    });
    const sprite = new EntitySprite("s1", "S1", "tex_1");
    sprite.transform.set({ x: 10, y: 20 });
    grid.addChild(sprite);
    scene.addChild(grid);

    const builder = new SnapshotBuilder({
      width: 640,
      height: 360,
      scaleMode: "letterbox",
      pixelArt: false,
    });
    const snap = builder.build(scene, 0);
    expect(snap.items).toHaveLength(1);
    expect(snap.items[0]!.entityId).toBe("s1");
  });

  it("deserializes CoreSys, CoreSysGrid, and CoreSysGridSeq from SceneDocument", () => {
    const manifest = parseProjectManifest({
      formatVersion: 1,
      name: "GridTest",
      seed: 1,
      entrySceneId: "sc1",
      settings: {
        tickRate: 60,
        viewport: { width: 640, height: 360, scaleMode: "letterbox", pixelArt: false },
        physics: { adapter: "none" },
      },
      assets: {},
      scenes: { sc1: { key: "scenes.main", path: "main.u3scene.json" } },
      scripts: {},
    });

    const doc = parseSceneDocument({
      formatVersion: 1,
      id: "sc1",
      name: "Main",
      root: {
        id: "root",
        type: "Scene",
        children: [
          { id: "sys", type: "CoreSys", name: "GameSys" },
          {
            id: "grid",
            type: "CoreSysGrid",
            offsetX: 16,
            offsetY: 32,
            cellWidth: 48,
            cellHeight: 48,
            cols: 6,
            rows: 4,
          },
          {
            id: "seq",
            type: "CoreSysGridSeq",
            cellWidth: 32,
            cellHeight: 32,
            cols: 5,
            rows: 2,
            orientation: "vertical",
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

    const scene = buildSceneFromDocument(doc, { manifest, scriptHost });
    expect(scene.findById("sys")).toBeInstanceOf(CoreSys);
    const grid = scene.findById("grid");
    expect(grid).toBeInstanceOf(CoreSysGrid);
    expect((grid as CoreSysGrid).offsetX).toBe(16);
    expect((grid as CoreSysGrid).cols).toBe(6);

    const seq = scene.findById("seq");
    expect(seq).toBeInstanceOf(CoreSysGridSeq);
    expect((seq as CoreSysGridSeq).orientation).toBe("vertical");
  });

  it("throws RangeError on invalid dimensions, out-of-range index, or out-of-bounds cell", () => {
    expect(
      () => new CoreSysGrid("bad", undefined, { cellWidth: 0, cellHeight: 32, cols: 2, rows: 2 }),
    ).toThrow(RangeError);
    expect(
      () => new CoreSysGrid("bad", undefined, { cellWidth: 32, cellHeight: -1, cols: 2, rows: 2 }),
    ).toThrow(RangeError);
    expect(
      () => new CoreSysGrid("bad", undefined, { cellWidth: 32, cellHeight: 32, cols: 0, rows: 2 }),
    ).toThrow(RangeError);
    expect(
      () =>
        new CoreSysGrid("bad", undefined, {
          offsetX: Number.NaN,
          cellWidth: 32,
          cellHeight: 32,
          cols: 2,
          rows: 2,
        }),
    ).toThrow(RangeError);

    const seq = new CoreSysGridSeq("s", undefined, {
      cellWidth: 32,
      cellHeight: 32,
      cols: 2,
      rows: 2,
    });
    expect(() => seq.indexToCell(-1)).toThrow(RangeError);
    expect(() => seq.indexToCell(4)).toThrow(RangeError);
    expect(() => seq.indexToCell(1.5)).toThrow(RangeError);
    expect(() => seq.cellToIndex({ col: 2, row: 0 })).toThrow(RangeError);
  });
});
