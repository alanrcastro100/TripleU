import type { EventBus } from "../core/EventBus.js";
import { Entity } from "../scene/Entity.js";
import { EntitySprite } from "../scene/EntitySprite.js";
import { EntityText } from "../scene/EntityText.js";
import { EntityTilingSprite } from "../scene/EntityTilingSprite.js";
import type { Scene } from "../scene/Scene.js";
import { computeFrameRect, evaluateEasing } from "./helpers.js";
import type {
  ActiveTween,
  AnimFinishedEventPayload,
  AnimFrameEventPayload,
  TweenFinishedEventPayload,
  TweenProperty,
} from "./types.js";

export { computeFrameRect, evaluateEasing };

const EPSILON = 1e-9;

function readTweenProperty(entity: Entity, property: TweenProperty): number {
  switch (property) {
    case "x":
      return entity.transform.x;
    case "y":
      return entity.transform.y;
    case "rotation":
      return entity.transform.rotation;
    case "scaleX":
      return entity.transform.scaleX;
    case "scaleY":
      return entity.transform.scaleY;
    case "skewX":
      return entity.transform.skewX;
    case "skewY":
      return entity.transform.skewY;
    case "pivotX":
      return entity.transform.pivotX;
    case "pivotY":
      return entity.transform.pivotY;
    case "anchorX":
      return entity.transform.anchorX;
    case "anchorY":
      return entity.transform.anchorY;
    case "alpha":
      if (
        entity instanceof EntitySprite ||
        entity instanceof EntityTilingSprite ||
        entity instanceof EntityText
      ) {
        return entity.alpha;
      }
      return 1;
    case "tilePositionX":
      return entity instanceof EntityTilingSprite ? entity.tilePositionX : 0;
    case "tilePositionY":
      return entity instanceof EntityTilingSprite ? entity.tilePositionY : 0;
  }
}

function writeTweenProperty(entity: Entity, property: TweenProperty, value: number): void {
  switch (property) {
    case "x":
      entity.transform.x = value;
      break;
    case "y":
      entity.transform.y = value;
      break;
    case "rotation":
      entity.transform.rotation = value;
      break;
    case "scaleX":
      entity.transform.scaleX = value;
      break;
    case "scaleY":
      entity.transform.scaleY = value;
      break;
    case "skewX":
      entity.transform.skewX = value;
      break;
    case "skewY":
      entity.transform.skewY = value;
      break;
    case "pivotX":
      entity.transform.pivotX = value;
      break;
    case "pivotY":
      entity.transform.pivotY = value;
      break;
    case "anchorX":
      entity.transform.anchorX = value;
      break;
    case "anchorY":
      entity.transform.anchorY = value;
      break;
    case "alpha": {
      const clamped = value < 0 ? 0 : value > 1 ? 1 : value;
      if (
        entity instanceof EntitySprite ||
        entity instanceof EntityTilingSprite ||
        entity instanceof EntityText
      ) {
        entity.alpha = clamped;
      }
      break;
    }
    case "tilePositionX":
      if (entity instanceof EntityTilingSprite) {
        entity.tilePositionX = value;
      }
      break;
    case "tilePositionY":
      if (entity instanceof EntityTilingSprite) {
        entity.tilePositionY = value;
      }
      break;
  }
}

export class AnimationSystem {
  private readonly events: EventBus;

  constructor(eventBus: EventBus) {
    this.events = eventBus;
  }

  step(scene: Scene, dt: number, tick: number): void {
    scene.traversePreOrder((node) => {
      if (node instanceof EntitySprite) {
        this.stepSpriteAnim(node, dt, tick);
      }
      if (node instanceof Entity && node.tweens.length > 0) {
        this.stepTweens(node, dt, tick);
      }
    }, false);
  }

  private stepSpriteAnim(sprite: EntitySprite, dt: number, tick: number): void {
    const state = sprite.animState;
    if (!state || !state.playing || state.paused || !sprite.spritesheet) {
      return;
    }
    const clip = sprite.clips.get(state.clipName);
    if (!clip || clip.frames.length === 0) {
      state.playing = false;
      return;
    }

    const frameDuration = 1 / clip.fps;
    state.accumulatorSec += dt;

    while (state.accumulatorSec + EPSILON >= frameDuration && state.playing) {
      state.accumulatorSec = Math.max(0, state.accumulatorSec - frameDuration);
      const len = clip.frames.length;

      if (clip.mode === "loop") {
        state.frameIndex = (state.frameIndex + 1) % len;
        this.emitAnimFrame(sprite.id, clip.name, state.frameIndex, clip.frames[state.frameIndex]!, tick);
      } else if (clip.mode === "stopAtLast") {
        if (state.frameIndex + 1 < len) {
          state.frameIndex += 1;
          this.emitAnimFrame(sprite.id, clip.name, state.frameIndex, clip.frames[state.frameIndex]!, tick);
        } else {
          state.playing = false;
          this.emitAnimFinished(sprite.id, clip.name, tick);
          break;
        }
      } else if (clip.mode === "reset") {
        if (state.frameIndex + 1 < len) {
          state.frameIndex += 1;
          this.emitAnimFrame(sprite.id, clip.name, state.frameIndex, clip.frames[state.frameIndex]!, tick);
        } else {
          const prev = state.frameIndex;
          state.frameIndex = 0;
          state.playing = false;
          if (prev !== 0) {
            this.emitAnimFrame(sprite.id, clip.name, 0, clip.frames[0]!, tick);
          }
          this.emitAnimFinished(sprite.id, clip.name, tick);
          break;
        }
      } else if (clip.mode === "reverse") {
        if (state.frameIndex - 1 >= 0) {
          state.frameIndex -= 1;
          this.emitAnimFrame(sprite.id, clip.name, state.frameIndex, clip.frames[state.frameIndex]!, tick);
        } else {
          state.playing = false;
          this.emitAnimFinished(sprite.id, clip.name, tick);
          break;
        }
      }
    }
  }

  private stepTweens(entity: Entity, dt: number, tick: number): void {
    // Iterate snapshot so callbacks on tween:finished can safely add/remove tweens
    const snapshot = [...entity.tweens];
    for (const tween of snapshot) {
      if (!tween.playing) continue;
      this.stepSingleTween(entity, tween, dt, tick);
    }
  }

  private stepSingleTween(
    entity: Entity,
    tween: ActiveTween,
    dt: number,
    tick: number,
  ): void {
    let stepDt = dt;
    if (tween.elapsedDelaySec + EPSILON < tween.delaySec) {
      tween.elapsedDelaySec += stepDt;
      if (tween.elapsedDelaySec + EPSILON < tween.delaySec) {
        return;
      }
      const overflow = tween.elapsedDelaySec - tween.delaySec;
      if (overflow <= EPSILON) {
        return;
      }
      stepDt = overflow;
    }

    if (!tween.initializedFrom) {
      tween.from = readTweenProperty(entity, tween.property);
      tween.initializedFrom = true;
    }

    let rawT: number;
    if (tween.durationTicks !== null) {
      tween.elapsedTicks += 1;
      rawT = tween.elapsedTicks / tween.durationTicks;
    } else {
      tween.elapsedSec += stepDt;
      rawT = tween.elapsedSec / tween.durationSec;
    }

    if (rawT + EPSILON >= 1) {
      if (tween.loop === "once") {
        writeTweenProperty(entity, tween.property, tween.to);
        tween.playing = false;
        const payload: TweenFinishedEventPayload = {
          entityId: entity.id,
          tweenId: tween.id,
          property: tween.property,
          tick,
        };
        this.events.emit("tween:finished", payload);
        return;
      }

      if (tween.loop === "loop") {
        if (tween.durationTicks !== null) {
          tween.elapsedTicks = tween.elapsedTicks % tween.durationTicks;
          rawT = tween.elapsedTicks / tween.durationTicks;
        } else {
          tween.elapsedSec = tween.elapsedSec % tween.durationSec;
          rawT = tween.elapsedSec / tween.durationSec;
        }
      } else if (tween.loop === "pingPong") {
        let cycles: number;
        if (tween.durationTicks !== null) {
          cycles = Math.floor(tween.elapsedTicks / tween.durationTicks);
          tween.elapsedTicks = tween.elapsedTicks % tween.durationTicks;
          rawT = tween.elapsedTicks / tween.durationTicks;
        } else {
          cycles = Math.floor((tween.elapsedSec + EPSILON) / tween.durationSec);
          tween.elapsedSec = Math.max(0, tween.elapsedSec - cycles * tween.durationSec);
          rawT = tween.elapsedSec / tween.durationSec;
        }
        if (cycles % 2 === 1) {
          tween.direction = tween.direction === 1 ? -1 : 1;
        }
      }
    }

    const effectiveT = tween.direction === 1 ? rawT : 1 - rawT;
    const eased = evaluateEasing(tween.easing, effectiveT);
    const value = tween.from + (tween.to - tween.from) * eased;
    writeTweenProperty(entity, tween.property, value);
  }

  private emitAnimFrame(
    entityId: string,
    clip: string,
    frameIndex: number,
    frame: number,
    tick: number,
  ): void {
    const payload: AnimFrameEventPayload = {
      entityId,
      clip,
      frameIndex,
      frame,
      tick,
    };
    this.events.emit("anim:frame", payload);
  }

  private emitAnimFinished(entityId: string, clip: string, tick: number): void {
    const payload: AnimFinishedEventPayload = {
      entityId,
      clip,
      tick,
    };
    this.events.emit("anim:finished", payload);
  }
}
