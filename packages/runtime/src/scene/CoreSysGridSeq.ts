import { CoreSysGrid, type CoreSysGridConfig, type GridCell } from "./CoreSysGrid.js";

export type GridOrientation = "horizontal" | "vertical";

export interface CoreSysGridSeqConfig extends CoreSysGridConfig {
  readonly orientation?: GridOrientation;
}

export class CoreSysGridSeq extends CoreSysGrid {
  readonly orientation: GridOrientation;

  constructor(id: string, name: string | undefined, config: CoreSysGridSeqConfig) {
    super(id, name, config);
    const orientation = config.orientation ?? "horizontal";
    if (orientation !== "horizontal" && orientation !== "vertical") {
      throw new RangeError(
        `Invalid CoreSysGridSeq orientation "${String(orientation)}": expected "horizontal" or "vertical"`,
      );
    }
    this.orientation = orientation;
  }

  indexToCell(index: number): GridCell {
    if (!Number.isInteger(index) || index < 0 || index >= this.totalCells) {
      throw new RangeError(
        `Grid index ${index} out of range [0, ${this.totalCells})`,
      );
    }
    if (this.orientation === "horizontal") {
      return {
        col: index % this.cols,
        row: Math.floor(index / this.cols),
      };
    }
    return {
      col: Math.floor(index / this.rows),
      row: index % this.rows,
    };
  }

  cellToIndex(cell: GridCell): number {
    if (!this.inBounds(cell)) {
      throw new RangeError(
        `Grid cell (${cell.col}, ${cell.row}) out of bounds (${this.cols}x${this.rows})`,
      );
    }
    if (this.orientation === "horizontal") {
      return cell.row * this.cols + cell.col;
    }
    return cell.col * this.rows + cell.row;
  }
}
