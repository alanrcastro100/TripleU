import { Entity } from "./Entity.js";
import type { Transform2DData } from "./Transform2D.js";

export class Camera extends Entity {
  active = true;
  private _zoom = 1;

  constructor(id: string, name?: string, zoom = 1, transform?: Partial<Transform2DData>) {
    super(id, name, transform);
    this.zoom = zoom;
  }

  get zoom(): number {
    return this._zoom;
  }

  set zoom(value: number) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`Camera zoom must be > 0, received ${String(value)}`);
    }
    this._zoom = value;
  }
}
