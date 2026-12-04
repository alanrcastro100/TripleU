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
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly cols: number;
  readonly rows: number;
}

const DIRS_4: readonly (readonly [number, number])[] = [
  [0, -1], // N
  [1, 0], // E
  [0, 1], // S
  [-1, 0], // W
];

const DIRS_8: readonly (readonly [number, number])[] = [
  [0, -1], // N
  [1, -1], // NE
  [1, 0], // E
  [1, 1], // SE
  [0, 1], // S
  [-1, 1], // SW
  [-1, 0], // W
  [-1, -1], // NW
];

export class CoreSysGrid extends CoreSys {
  offsetX: number;
  offsetY: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly cols: number;
  readonly rows: number;

  constructor(id: string, name: string | undefined, config: CoreSysGridConfig) {
    super(id, name);

    const offsetX = config.offsetX ?? 0;
    const offsetY = config.offsetY ?? 0;

    if (!Number.isFinite(offsetX) || !Number.isFinite(offsetY)) {
      throw new RangeError("CoreSysGrid offset must be finite numbers");
    }
    if (
      !Number.isFinite(config.cellWidth) ||
      config.cellWidth <= 0 ||
      !Number.isFinite(config.cellHeight) ||
      config.cellHeight <= 0
    ) {
      throw new RangeError(
        "CoreSysGrid cellWidth and cellHeight must be positive finite numbers",
      );
    }
    if (
      !Number.isInteger(config.cols) ||
      config.cols < 1 ||
      !Number.isInteger(config.rows) ||
      config.rows < 1
    ) {
      throw new RangeError("CoreSysGrid cols and rows must be positive integers");
    }

    this.offsetX = offsetX;
    this.offsetY = offsetY;
    this.cellWidth = config.cellWidth;
    this.cellHeight = config.cellHeight;
    this.cols = config.cols;
    this.rows = config.rows;
  }

  get totalCells(): number {
    return this.cols * this.rows;
  }

  inBounds(cell: GridCell): boolean {
    return (
      Number.isInteger(cell.col) &&
      Number.isInteger(cell.row) &&
      cell.col >= 0 &&
      cell.col < this.cols &&
      cell.row >= 0 &&
      cell.row < this.rows
    );
  }

  cellToWorld(cell: GridCell, align: CellAlign = "center"): WorldPoint {
    const offset = align === "center" ? 0.5 : 0;
    return {
      x: this.offsetX + (cell.col + offset) * this.cellWidth,
      y: this.offsetY + (cell.row + offset) * this.cellHeight,
    };
  }

  worldToCell(x: number, y: number): GridCell {
    return {
      col: Math.floor((x - this.offsetX) / this.cellWidth),
      row: Math.floor((y - this.offsetY) / this.cellHeight),
    };
  }

  neighbors(cell: GridCell, includeDiagonal = false): readonly GridCell[] {
    const dirs = includeDiagonal ? DIRS_8 : DIRS_4;
    const result: GridCell[] = [];
    for (const [dc, dr] of dirs) {
      const next: GridCell = { col: cell.col + dc, row: cell.row + dr };
      if (this.inBounds(next)) {
        result.push(next);
      }
    }
    return result;
  }
}
