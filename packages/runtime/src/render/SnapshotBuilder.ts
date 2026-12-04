import { Entity } from "../scene/Entity.js";
import { EntitySprite, type NineSliceConfig } from "../scene/EntitySprite.js";
import { EntityText, type TextMode, type TextStyleConfig } from "../scene/EntityText.js";
import { EntityTilingSprite } from "../scene/EntityTilingSprite.js";
import type { Node, RenderSpace } from "../scene/Node.js";
import type { Scene } from "../scene/Scene.js";
import { MissingAssetError } from "../serialization/errors.js";

export interface ViewportConfig {
  readonly width: number;
  readonly height: number;
  readonly scaleMode: "letterbox" | "stretch" | "integer";
  readonly pixelArt: boolean;
}

export interface RenderAnimState {
  readonly clip: string;
  readonly frame: number;
  readonly frameRect: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
}

export interface RenderItemBase {
  readonly entityId: string;
  readonly space: RenderSpace;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly skewX: number;
  readonly skewY: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly zIndex: number;
  readonly alpha: number;
  readonly tint: number;
  readonly visible: boolean;
}

export interface SpriteRenderItem extends RenderItemBase {
  readonly kind: "sprite";
  readonly assetId: string;
  readonly nineSlice?: Readonly<NineSliceConfig>;
  readonly anim?: RenderAnimState;
}

export interface TilingSpriteRenderItem extends RenderItemBase {
  readonly kind: "tilingSprite";
  readonly assetId: string;
  readonly width: number;
  readonly height: number;
  readonly tilePositionX: number;
  readonly tilePositionY: number;
  readonly tileScaleX: number;
  readonly tileScaleY: number;
  readonly tileRotation: number;
}

export interface TextRenderItem extends RenderItemBase {
  readonly kind: "text";
  readonly text: string;
  readonly mode: TextMode;
  readonly fontAssetId?: string;
  readonly style: Readonly<TextStyleConfig>;
}

export type RenderItem =
  | SpriteRenderItem
  | TilingSpriteRenderItem
  | TextRenderItem;

export interface RenderCamera {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rotation: number;
}

export interface RenderSnapshot {
  readonly tick: number;
  readonly camera: RenderCamera;
  readonly viewport: ViewportConfig;
  readonly items: readonly RenderItem[];
}

export class SnapshotBuilder {
  private viewport: ViewportConfig;

  constructor(viewport: ViewportConfig) {
    this.validateViewport(viewport);
    this.viewport = Object.freeze({ ...viewport });
  }

  setViewport(viewport: ViewportConfig): void {
    this.validateViewport(viewport);
    this.viewport = Object.freeze({ ...viewport });
  }

  getViewport(): ViewportConfig {
    return this.viewport;
  }

  build(scene: Scene, tick: number): RenderSnapshot {
    const entries: Array<{ item: RenderItem; order: number }> = [];
    let order = 0;

    const visit = (node: Node): void => {
      if (!node.enabled || node.pendingDestroy) return;
      if (node instanceof Entity && !node.visible) return;

      if (node instanceof EntitySprite) {
        if (!node.assetId) {
          throw new MissingAssetError("", `EntitySprite "${node.id}" has empty assetId`);
        }
        const base = this.buildBase(node, node.alpha, node.tint);
        const anim = node.getRenderAnimState();
        const item: SpriteRenderItem = Object.freeze({
          ...base,
          kind: "sprite",
          assetId: node.assetId,
          ...(node.nineSlice ? { nineSlice: Object.freeze({ ...node.nineSlice }) } : {}),
          ...(anim ? { anim } : {}),
        });
        entries.push({ item, order: order++ });
      } else if (node instanceof EntityTilingSprite) {
        if (!node.assetId) {
          throw new MissingAssetError(
            "",
            `EntityTilingSprite "${node.id}" has empty assetId`,
          );
        }
        const base = this.buildBase(node, node.alpha, node.tint);
        const item: TilingSpriteRenderItem = Object.freeze({
          ...base,
          kind: "tilingSprite",
          assetId: node.assetId,
          width: node.width,
          height: node.height,
          tilePositionX: node.tilePositionX,
          tilePositionY: node.tilePositionY,
          tileScaleX: node.tileScaleX,
          tileScaleY: node.tileScaleY,
          tileRotation: node.tileRotation,
        });
        entries.push({ item, order: order++ });
      } else if (node instanceof EntityText) {
        if (node.mode === "bitmap" && !node.fontAssetId) {
          throw new MissingAssetError(
            "",
            `EntityText "${node.id}" in bitmap mode requires fontAssetId`,
          );
        }
        const base = this.buildBase(node, node.alpha, node.tint);
        const item: TextRenderItem = Object.freeze({
          ...base,
          kind: "text",
          text: node.text,
          mode: node.mode,
          ...(node.fontAssetId ? { fontAssetId: node.fontAssetId } : {}),
          style: Object.freeze({ ...node.style }),
        });
        entries.push({ item, order: order++ });
      }

      for (const child of node.children) {
        visit(child);
      }
    };

    visit(scene);

    entries.sort((a, b) => {
      const spaceDiff =
        (a.item.space === "world" ? 0 : 1) - (b.item.space === "world" ? 0 : 1);
      if (spaceDiff !== 0) return spaceDiff;
      if (a.item.zIndex !== b.item.zIndex) return a.item.zIndex - b.item.zIndex;
      return a.order - b.order;
    });

    const activeCam = scene.getActiveCamera();
    let camera: RenderCamera;
    if (activeCam) {
      const w = activeCam.getWorldTransform();
      camera = Object.freeze({
        x: w.x,
        y: w.y,
        zoom: activeCam.zoom,
        rotation: w.rotation,
      });
    } else {
      camera = Object.freeze({
        x: this.viewport.width / 2,
        y: this.viewport.height / 2,
        zoom: 1,
        rotation: 0,
      });
    }

    return Object.freeze({
      tick,
      camera,
      viewport: this.viewport,
      items: Object.freeze(entries.map((e) => e.item)),
    });
  }

  private buildBase(entity: Entity, alpha: number, tint: number): RenderItemBase {
    const w = entity.getWorldTransform();
    return {
      entityId: entity.id,
      space: entity.getResolvedSpace(),
      x: w.x,
      y: w.y,
      rotation: w.rotation,
      scaleX: w.scaleX,
      scaleY: w.scaleY,
      skewX: w.skewX,
      skewY: w.skewY,
      anchorX: entity.transform.anchorX,
      anchorY: entity.transform.anchorY,
      pivotX: entity.transform.pivotX,
      pivotY: entity.transform.pivotY,
      zIndex: entity.zIndex,
      alpha,
      tint,
      visible: true,
    };
  }

  private validateViewport(vp: ViewportConfig): void {
    if (
      !Number.isFinite(vp.width) ||
      vp.width <= 0 ||
      !Number.isFinite(vp.height) ||
      vp.height <= 0
    ) {
      throw new RangeError("Viewport dimensions must be positive finite numbers");
    }
  }
}
