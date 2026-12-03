import { Entity } from "./Entity.js";
import type { Transform2DData } from "./Transform2D.js";

export interface NineSliceConfig {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export class EntitySprite extends Entity {
  assetId: string;
  tint = 0xffffff;
  nineSlice: NineSliceConfig | null = null;

  private _alpha = 1;

  constructor(
    id: string,
    name?: string,
    assetId = "",
    transform?: Partial<Transform2DData>,
  ) {
    super(id, name, transform);
    this.assetId = assetId;
  }

  get alpha(): number {
    return this._alpha;
  }

  set alpha(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(`alpha must be in [0, 1], received ${String(value)}`);
    }
    this._alpha = value;
  }
}
