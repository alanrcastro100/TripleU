# LLD: `CoreSys`, `CoreSysGrid`, and `CoreSysGridSeq`

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`00-architecture-overview.md`](../00-architecture-overview.md), [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md)

---

## 1. Purpose
Introduces `CoreSys`, the base class for non-spatial logic-only service nodes in the scene graph, along with `CoreSysGrid` (2D cell-to-world coordinate mapping, bounds checking, and deterministic neighbor queries) and `CoreSysGridSeq` (1D sequential index ↔ 2D cell mapping with `"horizontal"` or `"vertical"` orientation) for tilemaps, board games, inventory grids, and tactical layouts.

## 2. Public API Signatures

```ts
// packages/runtime/src/scene/CoreSys.ts

import { Node } from "./Node.js";

/** Base class for logic-only service nodes (no Transform2D, never rendered). */
export class CoreSys extends Node {
  constructor(id: string, name?: string);
}
```

```ts
// packages/runtime/src/scene/CoreSysGrid.ts

import { CoreSys } from "./CoreSys.js";

export interface GridCell {
  readonly col: number;
  readonly row: number;
}

export interface WorldPoint {
  readonly x: number;
  readonly y: number;
}

export type CellAlign = "center" | "topLeft";

export interface CoreSysGridConfig {
  readonly offsetX?: number;   // Default: 0
  readonly offsetY?: number;   // Default: 0
  readonly cellWidth: number;  // Must be finite > 0
  readonly cellHeight: number; // Must be finite > 0
  readonly cols: number;       // Must be integer >= 1
  readonly rows: number;       // Must be integer >= 1
}

export class CoreSysGrid extends CoreSys {
  offsetX: number;
  offsetY: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly cols: number;
  readonly rows: number;

  constructor(id: string, name: string | undefined, config: CoreSysGridConfig);

  /** Total number of cells (`cols * rows`). */
  get totalCells(): number;

  /** Returns true iff `col` and `row` are integers within `[0, cols)` × `[0, rows)`. */
  inBounds(cell: GridCell): boolean;

  /**
   * Converts a grid cell to world coordinates.
   * - `"center"` (default): `(offsetX + (col + 0.5) * cellWidth, offsetY + (row + 0.5) * cellHeight)`
   * - `"topLeft"`: `(offsetX + col * cellWidth, offsetY + row * cellHeight)`
   */
  cellToWorld(cell: GridCell, align?: CellAlign): WorldPoint;

  /**
   * Converts a world coordinate `(x, y)` to integer grid coordinates using `Math.floor`.
   * May return out-of-bounds coordinates; callers check `inBounds()` as needed.
   */
  worldToCell(x: number, y: number): GridCell;

  /**
   * Returns in-bounds neighboring cells in deterministic clockwise order starting North:
   * - 4-way (`includeDiagonal = false`, default): N, E, S, W
   * - 8-way (`includeDiagonal = true`): N, NE, E, SE, S, SW, W, NW
   */
  neighbors(cell: GridCell, includeDiagonal?: boolean): readonly GridCell[];
}
```

```ts
// packages/runtime/src/scene/CoreSysGridSeq.ts

import { CoreSysGrid, type CoreSysGridConfig, type GridCell } from "./CoreSysGrid.js";

export type GridOrientation = "horizontal" | "vertical";

export interface CoreSysGridSeqConfig extends CoreSysGridConfig {
  /** Default: `"horizontal"` (row-major). `"vertical"` is column-major. */
  readonly orientation?: GridOrientation;
}

export class CoreSysGridSeq extends CoreSysGrid {
  readonly orientation: GridOrientation;

  constructor(id: string, name: string | undefined, config: CoreSysGridSeqConfig);

  /**
   * Maps a 0-based sequential index in `[0, totalCells)` to its `{ col, row }` cell.
   * - `"horizontal"`: `col = index % cols`, `row = Math.floor(index / cols)`
   * - `"vertical"`:   `col = Math.floor(index / rows)`, `row = index % rows`
   */
  indexToCell(index: number): GridCell;

  /**
   * Maps an in-bounds `{ col, row }` cell to its 0-based sequential index in `[0, totalCells)`.
   * - `"horizontal"`: `row * cols + col`
   * - `"vertical"`:   `col * rows + row`
   */
  cellToIndex(cell: GridCell): number;
}
```

### Serialization Support (`.u3scene.json`)
`SerializedNode` supports optional grid properties for `"CoreSysGrid"` and `"CoreSysGridSeq"` (already listed in `SerializedNodeType`):
```ts
// Optional fields on SerializedNode for CoreSysGrid / CoreSysGridSeq
readonly offsetX?: number;
readonly offsetY?: number;
readonly cellWidth?: number;
readonly cellHeight?: number;
readonly cols?: number;
readonly rows?: number;
readonly orientation?: GridOrientation;
```
`buildSceneFromDocument` instantiates `CoreSys`, `CoreSysGrid`, and `CoreSysGridSeq` instead of falling back to plain `Node`.

## 3. Data Structures & State
- Pure lightweight value-holding `Node` subclasses with zero allocations during `inBounds`, `cellToWorld`, `worldToCell`, `indexToCell`, and `cellToIndex` beyond the returned plain `{ col, row }` or `{ x, y }` object.
- `CoreSys` nodes can live anywhere in the scene graph and host `Script` instances (e.g., a level grid controller script attached directly to a `CoreSysGrid` node), and `Entity` children beneath a `CoreSys` node still inherit transforms from their nearest `Entity` ancestor (existing `Entity.findNearestParentEntity()` behavior).

## 4. Invariants
1. **Non-spatial:** `CoreSys` does not extend `Entity`, has no `Transform2D`, is never emitted as a `RenderItem` by `SnapshotBuilder`, and is never registered with `PhysicsAdapter`.
2. **Valid dimensions at construction:** `cellWidth > 0`, `cellHeight > 0` (finite), `cols >= 1`, `rows >= 1` (integers), and finite `offsetX` / `offsetY`.
3. **Bijection in `CoreSysGridSeq`:** For every integer `i ∈ [0, totalCells)`, `cellToIndex(indexToCell(i)) === i`, and for every in-bounds cell `c`, `indexToCell(cellToIndex(c))` deep-equals `c`.
4. **Deterministic neighbor order:** `neighbors()` always returns in-bounds cells in exact clockwise order starting North (`[N, E, S, W]` or `[N, NE, E, SE, S, SW, W, NW]`).
5. **Coordinate round-trip:** For every cell `c`, `worldToCell(p.x, p.y)` where `p = cellToWorld(c, "center")` returns `c`.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `cellWidth <= 0` or `cellHeight <= 0` or non-finite | `RangeError` | `"CoreSysGrid cellWidth and cellHeight must be positive finite numbers"` |
| `cols < 1` or `rows < 1` or non-integer | `RangeError` | `"CoreSysGrid cols and rows must be positive integers"` |
| `offsetX` or `offsetY` non-finite | `RangeError` | `"CoreSysGrid offset must be finite numbers"` |
| `indexToCell(i)` with non-integer or `i < 0` or `i >= totalCells` | `RangeError` | Includes received `i` and valid `[0, totalCells)` range |
| `cellToIndex(cell)` with `!inBounds(cell)` | `RangeError` | Includes `(col, row)` and grid bounds `(cols, rows)` |
| `orientation` not `"horizontal"` or `"vertical"` | `SchemaValidationError` / `RangeError` | Includes invalid orientation string |

## 6. Example Usage

```ts
const grid = new CoreSysGridSeq("board", "BoardGrid", {
  offsetX: 160,
  offsetY: 80,
  cellWidth: 64,
  cellHeight: 64,
  cols: 8,
  rows: 6,
  orientation: "horizontal",
});

const center = grid.cellToWorld({ col: 2, row: 3 }); // { x: 320, y: 304 }
const cell = grid.worldToCell(center.x, center.y);   // { col: 2, row: 3 }
const idx = grid.cellToIndex(cell);                  // 26
const adj = grid.neighbors(cell);                    // [N, E, S, W] in bounds
```

## 7. Non-Goals
- Storing arbitrary per-cell game state/occupancy arrays (owned by user scripts so game data stays domain-specific).
- Pathfinding algorithms (A*, Dijkstra, flow fields — user scripts or optional utilities).
- Isometric or hexagonal grids (not in v1.0 spec).

## 8. Acceptance Tests (Vitest)
Colocated in `packages/runtime/src/scene/CoreSysGrid.test.ts`:
- [ ] `CoreSysGrid` converts `cellToWorld` (`"center"` and `"topLeft"`) and `worldToCell` accurately with non-zero `(offsetX, offsetY)` and non-square `(cellWidth, cellHeight)`.
- [ ] `inBounds` handles corners, edges, negative indices, and non-integer coordinates.
- [ ] `neighbors` returns exact clockwise `[N, E, S, W]` (4-way) and `[N, NE, E, SE, S, SW, W, NW]` (8-way) and clips correctly on corners/edges.
- [ ] `CoreSysGridSeq` bijection holds for every cell/index in both `"horizontal"` and `"vertical"` orientations.
- [ ] `SnapshotBuilder` ignores `CoreSys` / `CoreSysGrid` / `CoreSysGridSeq` nodes while still traversing any `Entity` descendants.
- [ ] `buildSceneFromDocument` deserializes `"CoreSys"`, `"CoreSysGrid"`, and `"CoreSysGridSeq"` nodes with full property hydration.
- [ ] Invalid constructor dimensions, out-of-range `indexToCell`, and out-of-bounds `cellToIndex` throw `RangeError`.
