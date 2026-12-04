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
