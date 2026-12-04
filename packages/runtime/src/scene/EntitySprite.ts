import { computeFrameRect } from "../animation/helpers.js";
import type {
  SpriteAnimClip,
  SpriteAnimPlaybackState,
  SpritesheetConfig,
} from "../animation/types.js";
import type { RenderAnimState } from "../render/SnapshotBuilder.js";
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
  spritesheet: SpritesheetConfig | null = null;
  readonly clips = new Map<string, SpriteAnimClip>();
  defaultClip: string | null = null;
  animState: SpriteAnimPlaybackState | null = null;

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

  defineClip(clip: SpriteAnimClip): void {
    if (!clip.name || clip.name.length === 0) {
      throw new RangeError("Animation clip name must be a non-empty string");
    }
    if (!Array.isArray(clip.frames) || clip.frames.length === 0) {
      throw new RangeError(`Animation clip "${clip.name}" must define at least 1 frame`);
    }
    if (!Number.isFinite(clip.fps) || clip.fps <= 0) {
      throw new RangeError(
        `Animation clip "${clip.name}" fps must be > 0, received ${String(clip.fps)}`,
      );
    }
    this.clips.set(clip.name, {
      ...clip,
      frames: [...clip.frames],
    });
  }

  playAnim(clipName: string, options?: { readonly restart?: boolean }): void {
    const clip = this.clips.get(clipName);
    if (!clip) {
      throw new RangeError(
        `Unknown animation clip "${clipName}" on EntitySprite "${this.id}"`,
      );
    }
    if (
      this.animState &&
      this.animState.clipName === clipName &&
      !options?.restart &&
      this.animState.playing
    ) {
      this.animState.paused = false;
      return;
    }
    const startIndex = clip.mode === "reverse" ? clip.frames.length - 1 : 0;
    this.animState = {
      clipName,
      frameIndex: startIndex,
      accumulatorSec: 0,
      playing: true,
      paused: false,
    };
  }

  stopAnim(): void {
    if (this.animState) {
      this.animState.playing = false;
      this.animState.paused = false;
    }
  }

  pauseAnim(): void {
    if (this.animState) {
      this.animState.paused = true;
    }
  }

  resumeAnim(): void {
    if (this.animState) {
      this.animState.paused = false;
    }
  }

  getRenderAnimState(): RenderAnimState | null {
    if (!this.spritesheet || !this.animState) return null;
    const clip = this.clips.get(this.animState.clipName);
    if (!clip || clip.frames.length === 0) return null;
    const safeIdx = Math.max(0, Math.min(this.animState.frameIndex, clip.frames.length - 1));
    const frame = clip.frames[safeIdx]!;
    const frameRect = computeFrameRect(this.spritesheet, frame, clip.row);
    return Object.freeze({
      clip: clip.name,
      frame,
      frameRect,
    });
  }
}
