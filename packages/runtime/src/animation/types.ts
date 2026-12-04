export type AnimPlaybackMode = "loop" | "reset" | "stopAtLast" | "reverse";

export interface SpritesheetConfig {
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly margin?: number;
  readonly spacing?: number;
  readonly columns?: number;
}

export interface SpriteAnimClip {
  readonly name: string;
  readonly frames: readonly number[];
  readonly row?: number;
  readonly fps: number;
  readonly mode: AnimPlaybackMode;
}

export interface FrameRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface AnimFrameEventPayload {
  readonly entityId: string;
  readonly clip: string;
  readonly frameIndex: number;
  readonly frame: number;
  readonly tick: number;
}

export interface AnimFinishedEventPayload {
  readonly entityId: string;
  readonly clip: string;
  readonly tick: number;
}

export type TweenProperty =
  | "x"
  | "y"
  | "rotation"
  | "scaleX"
  | "scaleY"
  | "skewX"
  | "skewY"
  | "pivotX"
  | "pivotY"
  | "anchorX"
  | "anchorY"
  | "alpha"
  | "tilePositionX"
  | "tilePositionY";

export type EasingName =
  | "linear"
  | "easeIn"
  | "easeOut"
  | "easeInOut"
  | "quartIn"
  | "quartOut"
  | "bounce";

export type TweenLoopMode = "once" | "loop" | "pingPong";

export interface TweenConfig {
  readonly id: string;
  readonly property: TweenProperty;
  readonly from?: number;
  readonly to: number;
  readonly durationSec?: number;
  readonly durationTicks?: number;
  readonly delaySec?: number;
  readonly easing?: EasingName;
  readonly loop?: TweenLoopMode;
  readonly autoplay?: boolean;
}

export interface TweenFinishedEventPayload {
  readonly entityId: string;
  readonly tweenId: string;
  readonly property: TweenProperty;
  readonly tick: number;
}

export interface SpriteAnimPlaybackState {
  readonly clipName: string;
  frameIndex: number;
  accumulatorSec: number;
  playing: boolean;
  paused: boolean;
}

export interface ActiveTween {
  readonly id: string;
  readonly property: TweenProperty;
  from: number;
  readonly to: number;
  readonly durationSec: number;
  readonly durationTicks: number | null;
  readonly delaySec: number;
  readonly easing: EasingName;
  readonly loop: TweenLoopMode;
  elapsedDelaySec: number;
  elapsedSec: number;
  elapsedTicks: number;
  direction: 1 | -1;
  playing: boolean;
  initializedFrom: boolean;
}
