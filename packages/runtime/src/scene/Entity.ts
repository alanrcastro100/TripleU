import type { ActiveTween, TweenConfig } from "../animation/types.js";
import { Node, type RenderSpace } from "./Node.js";
import {
  Transform2D,
  composeLocalMatrix,
  decomposeMatrix2D,
  multiplyMatrix2D,
  type Matrix2D,
  type Transform2DData,
  type WorldTransform2D,
} from "./Transform2D.js";

export interface ColliderConfig {
  shape: "box" | "circle";
  width?: number;
  height?: number;
  radius?: number;
  isTrigger: boolean;
  isStatic?: boolean;
  layer: number;
  mask: number;
}

export class Entity extends Node {
  readonly transform: Transform2D;
  zIndex = 0;
  visible = true;
  space: RenderSpace | null = null;
  collider: ColliderConfig | null = null;
  readonly tweens: ActiveTween[] = [];

  private _worldMatrix: Matrix2D | null = null;
  private _worldTransform: WorldTransform2D | null = null;

  constructor(id: string, name?: string, transform?: Partial<Transform2DData>) {
    super(id, name);
    this.transform = new Transform2D(transform, () => this.markTransformDirty());
  }

  getResolvedSpace(): RenderSpace {
    if (this.space !== null) return this.space;
    let cur = this.parent;
    while (cur !== null) {
      if (cur instanceof Entity && cur.space !== null) {
        return cur.space;
      }
      cur = cur.parent;
    }
    return "world";
  }

  getWorldMatrix(): Matrix2D {
    if (this._worldMatrix !== null) {
      return this._worldMatrix;
    }

    const local = composeLocalMatrix(this.transform);
    const parentEntity = this.findNearestParentEntity();
    const world =
      parentEntity !== null
        ? multiplyMatrix2D(parentEntity.getWorldMatrix(), local)
        : local;

    this._worldMatrix = world;
    this._worldTransform = null;
    return world;
  }

  getWorldTransform(): WorldTransform2D {
    if (this._worldTransform !== null) {
      return this._worldTransform;
    }
    const world = decomposeMatrix2D(this.getWorldMatrix());
    this._worldTransform = world;
    return world;
  }

  addTween(config: TweenConfig): ActiveTween {
    if (!config.id || config.id.length === 0) {
      throw new RangeError("Tween id must be a non-empty string");
    }
    const durationTicks = config.durationTicks ?? null;
    const durationSec = config.durationSec ?? 1;
    const delaySec = config.delaySec ?? 0;
    if (!Number.isFinite(delaySec) || delaySec < 0) {
      throw new RangeError(
        `Tween "${config.id}" delaySec must be >= 0, received ${String(delaySec)}`,
      );
    }
    if (durationTicks !== null) {
      if (!Number.isInteger(durationTicks) || durationTicks < 1) {
        throw new RangeError(
          `Tween "${config.id}" durationTicks must be an integer >= 1, received ${String(durationTicks)}`,
        );
      }
    } else if (!Number.isFinite(durationSec) || durationSec <= 0) {
      throw new RangeError(
        `Tween "${config.id}" durationSec must be > 0, received ${String(durationSec)}`,
      );
    }

    // Replace existing tween with same ID if present
    this.stopTween(config.id);

    const active: ActiveTween = {
      id: config.id,
      property: config.property,
      from: config.from ?? 0,
      to: config.to,
      durationSec,
      durationTicks,
      delaySec,
      easing: config.easing ?? "linear",
      loop: config.loop ?? "once",
      elapsedDelaySec: 0,
      elapsedSec: 0,
      elapsedTicks: 0,
      direction: 1,
      playing: config.autoplay !== false,
      initializedFrom: config.from !== undefined,
    };
    this.tweens.push(active);
    return active;
  }

  stopTween(id: string): boolean {
    const idx = this.tweens.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.tweens.splice(idx, 1);
    return true;
  }

  clearTweens(): void {
    this.tweens.length = 0;
  }

  markTransformDirty(): void {
    this._worldMatrix = null;
    this._worldTransform = null;
    for (const child of this.children) {
      if (child instanceof Entity) {
        child.markTransformDirty();
      } else {
        this.markDescendantEntitiesDirty(child);
      }
    }
  }

  protected override onParentChanged(): void {
    this.markTransformDirty();
  }

  private findNearestParentEntity(): Entity | null {
    let cur = this.parent;
    while (cur !== null) {
      if (cur instanceof Entity) return cur;
      cur = cur.parent;
    }
    return null;
  }

  private markDescendantEntitiesDirty(node: Node): void {
    for (const child of node.children) {
      if (child instanceof Entity) {
        child.markTransformDirty();
      } else {
        this.markDescendantEntitiesDirty(child);
      }
    }
  }
}
