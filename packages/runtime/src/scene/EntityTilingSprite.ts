import { Entity } from "./Entity.js";
import type { Transform2DData } from "./Transform2D.js";

export class EntityTilingSprite extends Entity {
  assetId: string;
  tilePositionX = 0;
  tilePositionY = 0;
  tileScaleX = 1;
  tileScaleY = 1;
  tileRotation = 0;
  tint = 0xffffff;

  private _width: number;
  private _height: number;
  private _alpha = 1;

  constructor(
    id: string,
    name?: string,
    assetId = "",
    width = 64,
    height = 64,
    transform?: Partial<Transform2DData>,
  ) {
    super(id, name, transform);
    this.assetId = assetId;
    this._width = 64;
    this._height = 64;
    this.width = width;
    this.height = height;
  }

  get width(): number {
    return this._width;
  }

  set width(value: number) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`width must be > 0, received ${String(value)}`);
    }
    this._width = value;
  }

  get height(): number {
    return this._height;
  }

  set height(value: number) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`height must be > 0, received ${String(value)}`);
    }
    this._height = value;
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
