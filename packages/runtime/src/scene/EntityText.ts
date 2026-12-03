import { Entity } from "./Entity.js";
import type { Transform2DData } from "./Transform2D.js";

export type TextMode = "standard" | "bitmap";

export interface TextStyleConfig {
  fontFamily?: string;
  fontSize: number;
  fill: number;
  align?: "left" | "center" | "right";
  wordWrapWidth?: number;
  lineHeight?: number;
  letterSpacing?: number;
  stroke?: number;
  strokeWidth?: number;
}

export class EntityText extends Entity {
  text: string;
  mode: TextMode;
  fontAssetId: string | null;
  style: TextStyleConfig;
  tint = 0xffffff;

  private _alpha = 1;

  constructor(
    id: string,
    name?: string,
    text = "",
    mode: TextMode = "standard",
    style: TextStyleConfig = { fontSize: 16, fill: 0xffffff },
    fontAssetId: string | null = null,
    transform?: Partial<Transform2DData>,
  ) {
    super(id, name, transform);
    this.text = text;
    this.mode = mode;
    this.style = { ...style };
    this.fontAssetId = fontAssetId;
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
