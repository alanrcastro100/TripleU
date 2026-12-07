import {
  CyclicSceneInstanceError,
  composeLocalMatrix,
  computeFrameRect,
  decomposeMatrix2D,
  expandSceneInstance,
  multiplyMatrix2D,
  type Matrix2D,
  type ProjectManifest,
  type RenderAnimState,
  type RenderCamera,
  type RenderItem,
  type RenderItemBase,
  type RenderSnapshot,
  type RenderSpace,
  type SceneDocument,
  type SerializedNode,
  type SpriteRenderItem,
  type TextRenderItem,
  type TilingSpriteRenderItem,
  type Transform2DData,
} from "@tripleu/runtime";

export const MISSING_TEXTURE_ASSET_ID = "__tripleu_missing_texture__";

export interface EditorCameraOverride {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rotation?: number;
}

export interface CyclicInstanceWarning {
  readonly nodeId: string;
  readonly cycle: readonly string[];
}

export interface ProjectSceneOptions {
  readonly manifest: ProjectManifest;
  readonly scene: SceneDocument;
  readonly scenes?: Readonly<Record<string, SceneDocument>>;
  readonly editorCamera?: EditorCameraOverride;
}

export interface ProjectedSceneResult {
  readonly snapshot: RenderSnapshot;
  readonly missingAssetNodeIds: readonly string[];
  readonly missingSceneInstanceNodeIds: readonly string[];
  readonly cyclicSceneInstances: readonly CyclicInstanceWarning[];
}

const ENTITY_TYPES = new Set<string>([
  "Entity",
  "EntitySprite",
  "EntityTilingSprite",
  "EntityText",
  "Camera",
]);

function resolveTransform(partial?: Partial<Transform2DData>): Transform2DData {
  return {
    x: partial?.x ?? 0,
    y: partial?.y ?? 0,
    rotation: partial?.rotation ?? 0,
    scaleX: partial?.scaleX ?? 1,
    scaleY: partial?.scaleY ?? 1,
    skewX: partial?.skewX ?? 0,
    skewY: partial?.skewY ?? 0,
    anchorX: partial?.anchorX ?? 0.5,
    anchorY: partial?.anchorY ?? 0.5,
    pivotX: partial?.pivotX ?? 0,
    pivotY: partial?.pivotY ?? 0,
  };
}

export function projectSceneToSnapshot(
  options: ProjectSceneOptions,
): ProjectedSceneResult {
  const { manifest, scene, editorCamera } = options;
  const viewport = manifest.settings.viewport;
  const entries: Array<{ item: RenderItem; order: number }> = [];
  const missingAssetNodeIds: string[] = [];
  const missingSceneInstanceNodeIds: string[] = [];
  const cyclicSceneInstances: CyclicInstanceWarning[] = [];
  let order = 0;
  let activeSceneCam: RenderCamera | null = null;

  const visit = (
    node: SerializedNode,
    parentMatrix: Matrix2D | null,
    inheritedSpace: RenderSpace,
  ): void => {
    if (node.enabled === false) return;

    if (node.type === "SceneInstance") {
      if (!options.scenes) return;
      try {
        const expanded = expandSceneInstance(node, {
          resolveScene: (id) => options.scenes![id],
          activeSceneStack: [scene.id],
          strictOverrides: false,
          strictMissingScene: false,
        });
        if (expanded.missingSceneId !== null) {
          missingSceneInstanceNodeIds.push(node.id);
          return;
        }
        visit(expanded.root, parentMatrix, inheritedSpace);
      } catch (err) {
        if (err instanceof CyclicSceneInstanceError) {
          cyclicSceneInstances.push({ nodeId: node.id, cycle: err.cycle });
          return;
        }
        throw err;
      }
      return;
    }

    const isEntity = ENTITY_TYPES.has(node.type);
    if (isEntity && node.visible === false) return;

    const resolvedSpace: RenderSpace =
      isEntity && node.space !== undefined ? node.space : inheritedSpace;

    let worldMatrix = parentMatrix;
    let tf: Transform2DData | null = null;

    if (isEntity) {
      tf = resolveTransform(node.transform);
      const local = composeLocalMatrix(tf);
      worldMatrix = parentMatrix ? multiplyMatrix2D(parentMatrix, local) : local;
    }

    if (node.type === "Camera" && node.active !== false && !activeSceneCam && worldMatrix) {
      const w = decomposeMatrix2D(worldMatrix);
      activeSceneCam = Object.freeze({
        x: w.x,
        y: w.y,
        zoom: node.zoom ?? 1,
        rotation: w.rotation,
      });
    } else if (node.type === "EntitySprite" && worldMatrix && tf) {
      const rawId = node.assetId ?? "";
      const entry = manifest.assets[rawId];
      const hasTexture = entry !== undefined && entry.type === "texture";
      if (!hasTexture) {
        missingAssetNodeIds.push(node.id);
      }
      const w = decomposeMatrix2D(worldMatrix);
      const base: RenderItemBase = {
        entityId: node.id,
        space: resolvedSpace,
        x: w.x,
        y: w.y,
        rotation: w.rotation,
        scaleX: w.scaleX,
        scaleY: w.scaleY,
        skewX: w.skewX,
        skewY: w.skewY,
        anchorX: tf.anchorX,
        anchorY: tf.anchorY,
        pivotX: tf.pivotX,
        pivotY: tf.pivotY,
        zIndex: node.zIndex ?? 0,
        alpha: node.alpha ?? 1,
        tint: node.tint ?? 0xffffff,
        visible: true,
      };
      let anim: RenderAnimState | undefined;
      if (node.spritesheet && node.clips && node.clips.length > 0) {
        const clip =
          (node.defaultClip
            ? node.clips.find((c) => c.name === node.defaultClip)
            : undefined) ?? node.clips[0];
        if (clip && clip.frames.length > 0) {
          const frame = clip.frames[0]!;
          anim = Object.freeze({
            clip: clip.name,
            frame,
            frameRect: computeFrameRect(node.spritesheet, frame, clip.row),
          });
        }
      }
      const item: SpriteRenderItem = Object.freeze({
        ...base,
        kind: "sprite",
        assetId: hasTexture ? rawId : MISSING_TEXTURE_ASSET_ID,
        ...(node.nineSlice ? { nineSlice: Object.freeze({ ...node.nineSlice }) } : {}),
        ...(anim ? { anim } : {}),
      });
      entries.push({ item, order: order++ });
    } else if (node.type === "EntityTilingSprite" && worldMatrix && tf) {
      const rawId = node.assetId ?? "";
      const entry = manifest.assets[rawId];
      const hasTexture = entry !== undefined && entry.type === "texture";
      if (!hasTexture) {
        missingAssetNodeIds.push(node.id);
      }
      const w = decomposeMatrix2D(worldMatrix);
      const base: RenderItemBase = {
        entityId: node.id,
        space: resolvedSpace,
        x: w.x,
        y: w.y,
        rotation: w.rotation,
        scaleX: w.scaleX,
        scaleY: w.scaleY,
        skewX: w.skewX,
        skewY: w.skewY,
        anchorX: tf.anchorX,
        anchorY: tf.anchorY,
        pivotX: tf.pivotX,
        pivotY: tf.pivotY,
        zIndex: node.zIndex ?? 0,
        alpha: node.alpha ?? 1,
        tint: node.tint ?? 0xffffff,
        visible: true,
      };
      const item: TilingSpriteRenderItem = Object.freeze({
        ...base,
        kind: "tilingSprite",
        assetId: hasTexture ? rawId : MISSING_TEXTURE_ASSET_ID,
        width: node.width ?? 64,
        height: node.height ?? 64,
        tilePositionX: node.tilePositionX ?? 0,
        tilePositionY: node.tilePositionY ?? 0,
        tileScaleX: node.tileScaleX ?? 1,
        tileScaleY: node.tileScaleY ?? 1,
        tileRotation: node.tileRotation ?? 0,
      });
      entries.push({ item, order: order++ });
    } else if (node.type === "EntityText" && worldMatrix && tf) {
      const mode = node.mode ?? "standard";
      let fontAssetId = node.fontAssetId;
      if (mode === "bitmap") {
        const entry = fontAssetId ? manifest.assets[fontAssetId] : undefined;
        if (!entry || entry.type !== "bitmapFont") {
          missingAssetNodeIds.push(node.id);
          fontAssetId = undefined;
        }
      }
      const w = decomposeMatrix2D(worldMatrix);
      const base: RenderItemBase = {
        entityId: node.id,
        space: resolvedSpace,
        x: w.x,
        y: w.y,
        rotation: w.rotation,
        scaleX: w.scaleX,
        scaleY: w.scaleY,
        skewX: w.skewX,
        skewY: w.skewY,
        anchorX: tf.anchorX,
        anchorY: tf.anchorY,
        pivotX: tf.pivotX,
        pivotY: tf.pivotY,
        zIndex: node.zIndex ?? 0,
        alpha: node.alpha ?? 1,
        tint: node.tint ?? 0xffffff,
        visible: true,
      };
      const item: TextRenderItem = Object.freeze({
        ...base,
        kind: "text",
        text: node.text ?? "",
        mode: fontAssetId || mode === "standard" ? mode : "standard",
        ...(fontAssetId ? { fontAssetId } : {}),
        style: Object.freeze({
          fontSize: node.style?.fontSize ?? 16,
          fill: node.style?.fill ?? 0xffffff,
          ...node.style,
        }),
      });
      entries.push({ item, order: order++ });
    } else if (node.type === "SoundBasic") {
      const rawId = node.assetId ?? "";
      const entry = manifest.assets[rawId];
      if (!entry || entry.type !== "audio") {
        missingAssetNodeIds.push(node.id);
      }
    } else if (node.type === "SoundComplex") {
      const states = node.states ?? {};
      const stateValues = Object.values(states);
      if (
        stateValues.length > 0 &&
        stateValues.some((cfg) => {
          const entry = manifest.assets[cfg.assetId];
          return !entry || entry.type !== "audio";
        })
      ) {
        missingAssetNodeIds.push(node.id);
      }
    }

    if (node.children) {
      for (const child of node.children) {
        visit(child, worldMatrix, resolvedSpace);
      }
    }
  };

  visit(scene.root, null, "world");

  entries.sort((a, b) => {
    const spaceDiff =
      (a.item.space === "world" ? 0 : 1) - (b.item.space === "world" ? 0 : 1);
    if (spaceDiff !== 0) return spaceDiff;
    if (a.item.zIndex !== b.item.zIndex) return a.item.zIndex - b.item.zIndex;
    return a.order - b.order;
  });

  const camera: RenderCamera = editorCamera
    ? Object.freeze({
        x: editorCamera.x,
        y: editorCamera.y,
        zoom: editorCamera.zoom,
        rotation: editorCamera.rotation ?? 0,
      })
    : activeSceneCam ??
      Object.freeze({
        x: viewport.width * 0.5,
        y: viewport.height * 0.5,
        zoom: 1,
        rotation: 0,
      });

  const snapshot: RenderSnapshot = Object.freeze({
    tick: 0,
    camera,
    viewport: Object.freeze({ ...viewport }),
    items: Object.freeze(entries.map((e) => e.item)),
  });

  return {
    snapshot,
    missingAssetNodeIds,
    missingSceneInstanceNodeIds,
    cyclicSceneInstances,
  };
}
