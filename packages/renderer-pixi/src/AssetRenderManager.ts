import {
  MissingAssetError,
  type ProjectManifest,
  type RenderItem,
  type RenderSnapshot,
  type SpriteRenderItem,
  type TextMode,
  type TextRenderItem,
  type TextStyleConfig,
  type TilingSpriteRenderItem,
  type ViewportConfig,
} from "@tripleu/runtime";
import {
  Application,
  Assets,
  BitmapText,
  Container,
  NineSliceSprite,
  Rectangle,
  Sprite,
  Text,
  TextStyle,
  Texture,
  TilingSprite,
} from "pixi.js";
import {
  computeViewportLayout,
  containerToViewport,
  interpolateCamera,
  interpolateRenderItem,
  type ViewportLayout,
} from "./interpolation.js";

export interface AssetRenderManagerOptions {
  readonly container: HTMLElement;
  readonly viewport: ViewportConfig;
  readonly backgroundColor?: number;
  readonly backgroundAlpha?: number;
  readonly maxDpr?: number;
  readonly resolveAssetUrl?: (assetId: string, relativePath: string) => string;
}

type ManagedDisplayObject =
  | Sprite
  | NineSliceSprite
  | TilingSprite
  | Text
  | BitmapText;

interface ManagedEntry {
  kind: RenderItem["kind"];
  mode?: TextMode;
  hasNineSlice: boolean;
  displayObject: ManagedDisplayObject;
  space: "world" | "screen";
  assetId?: string;
  lastFrameRectKey?: string;
  lastStyleKey?: string;
}

function buildTextStyleKey(style: TextStyleConfig, fontFamily?: string): string {
  return JSON.stringify([
    fontFamily ?? style.fontFamily ?? "sans-serif",
    style.fontSize,
    style.fill,
    style.align ?? "left",
    style.wordWrapWidth ?? null,
    style.lineHeight ?? null,
    style.letterSpacing ?? null,
    style.stroke ?? null,
    style.strokeWidth ?? null,
  ]);
}

function toPixiTextStyle(style: TextStyleConfig, fontFamily?: string): TextStyle {
  return new TextStyle({
    fontFamily: fontFamily ?? style.fontFamily ?? "sans-serif",
    fontSize: style.fontSize,
    fill: style.fill,
    align: style.align ?? "left",
    ...(style.wordWrapWidth !== undefined
      ? { wordWrap: true, wordWrapWidth: style.wordWrapWidth }
      : {}),
    ...(style.lineHeight !== undefined ? { lineHeight: style.lineHeight } : {}),
    ...(style.letterSpacing !== undefined ? { letterSpacing: style.letterSpacing } : {}),
    ...(style.stroke !== undefined
      ? { stroke: { color: style.stroke, width: style.strokeWidth ?? 1 } }
      : {}),
  });
}

export class AssetRenderManager {
  readonly viewport: ViewportConfig;

  private readonly container: HTMLElement;
  private backgroundColor: number;
  private backgroundAlpha: number;
  private readonly maxDpr: number | undefined;
  private readonly resolveAssetUrl: (assetId: string, relativePath: string) => string;

  private app: Application | null = null;
  private stageRoot: Container | null = null;
  private worldLayer: Container | null = null;
  private screenLayer: Container | null = null;
  private layout: ViewportLayout;

  private readonly textures = new Map<string, Texture>();
  private readonly subTextures = new Map<string, Texture>();
  private readonly fontFamilies = new Map<string, string>();
  private readonly objects = new Map<string, ManagedEntry>();
  private disposed = false;

  constructor(options: AssetRenderManagerOptions) {
    this.container = options.container;
    this.viewport = Object.freeze({ ...options.viewport });
    this.backgroundColor = options.backgroundColor ?? 0x000000;
    this.backgroundAlpha = options.backgroundAlpha ?? 1;
    this.maxDpr = options.maxDpr;
    this.resolveAssetUrl = options.resolveAssetUrl ?? ((_id, rel) => rel);
    this.layout = computeViewportLayout(
      this.viewport,
      Math.max(1, options.container.clientWidth || options.viewport.width),
      Math.max(1, options.container.clientHeight || options.viewport.height),
      this.resolveDpr(),
    );
  }

  async init(): Promise<void> {
    if (this.disposed) {
      throw new Error("Cannot initialize a disposed AssetRenderManager");
    }
    if (this.app) return;

    const dpr = this.resolveDpr();
    const width = Math.max(1, this.container.clientWidth || this.viewport.width);
    const height = Math.max(1, this.container.clientHeight || this.viewport.height);

    const app = new Application();
    await app.init({
      width,
      height,
      backgroundColor: this.backgroundColor,
      backgroundAlpha: this.backgroundAlpha,
      antialias: !this.viewport.pixelArt,
      roundPixels: this.viewport.pixelArt,
      resolution: dpr,
      autoDensity: true,
      preserveDrawingBuffer: true,
    });

    // If dispose() was called while app.init() was in flight (e.g. React StrictMode or fast tab switch),
    // destroy the newly created WebGL app immediately without appending a ghost canvas to the container.
    if (this.disposed) {
      app.destroy(true);
      return;
    }

    this.app = app;
    app.canvas.style.position = "absolute";
    app.canvas.style.inset = "0";
    app.canvas.style.display = "block";
    this.container.appendChild(app.canvas);

    this.stageRoot = new Container();
    this.worldLayer = new Container();
    this.screenLayer = new Container();
    this.stageRoot.addChild(this.worldLayer);
    this.stageRoot.addChild(this.screenLayer);
    app.stage.addChild(this.stageRoot);

    this.resize(width, height, dpr);
  }

  async loadAssets(manifest: ProjectManifest, baseUrl = ""): Promise<void> {
    this.assertInitialized();
    const prefix = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;

    const entries = Object.entries(manifest.assets).filter(
      ([, e]) => e.type === "texture" || e.type === "font" || e.type === "bitmapFont",
    );

    await Promise.all(
      entries.map(async ([assetId, entry]) => {
        const rawPath = this.resolveAssetUrl(assetId, entry.path);
        const url =
          prefix &&
          !rawPath.startsWith("http") &&
          !rawPath.startsWith("/") &&
          !rawPath.startsWith("data:")
            ? `${prefix}/${rawPath}`
            : rawPath;

        if (entry.type === "texture") {
          const texture = await Assets.load<Texture>(url);
          if (this.viewport.pixelArt) {
            texture.source.scaleMode = "nearest";
          }
          this.textures.set(assetId, texture);
        } else if (entry.type === "bitmapFont") {
          const loaded = await Assets.load<{ fontFamily?: string }>(url);
          this.fontFamilies.set(assetId, loaded?.fontFamily ?? entry.key);
        } else if (entry.type === "font") {
          const loaded = await Assets.load<{ family?: string }>(url);
          this.fontFamilies.set(assetId, loaded?.family ?? entry.key);
        }
      }),
    );
  }

  /** Registers an already-created PixiJS Texture directly (handy for procedural textures). */
  registerTexture(assetId: string, texture: Texture): void {
    if (this.viewport.pixelArt) {
      texture.source.scaleMode = "nearest";
    }
    this.textures.set(assetId, texture);

    // Invalidate any cached sub-textures or live display objects bound to the previous texture
    const subPrefix = `${assetId}:`;
    for (const [key, sub] of this.subTextures) {
      if (key.startsWith(subPrefix)) {
        sub.destroy(false);
        this.subTextures.delete(key);
      }
    }
    for (const entry of this.objects.values()) {
      if (entry.assetId === assetId) {
        entry.assetId = undefined;
        entry.lastFrameRectKey = undefined;
      }
    }
  }

  setBackground(color: number, alpha = 1): void {
    this.backgroundColor = color;
    this.backgroundAlpha = alpha;
    if (this.app) {
      this.app.renderer.background.color = color;
      this.app.renderer.background.alpha = alpha;
    }
  }

  getCanvas(): HTMLCanvasElement {
    this.assertInitialized();
    return this.app!.canvas;
  }

  getLayout(): ViewportLayout {
    return this.layout;
  }

  resize(containerWidth: number, containerHeight: number, dpr?: number): ViewportLayout {
    const resolvedDpr = dpr ?? this.resolveDpr();
    this.layout = computeViewportLayout(
      this.viewport,
      containerWidth,
      containerHeight,
      resolvedDpr,
    );

    if (this.app && this.stageRoot) {
      this.app.renderer.resize(containerWidth, containerHeight, resolvedDpr);
      this.stageRoot.position.set(this.layout.offsetX, this.layout.offsetY);
      this.stageRoot.scale.set(this.layout.scaleX, this.layout.scaleY);
    }

    return this.layout;
  }

  clientToViewport(clientX: number, clientY: number): { readonly x: number; readonly y: number } {
    const rect = this.getCanvas().getBoundingClientRect();
    return containerToViewport(clientX - rect.left, clientY - rect.top, this.layout);
  }

  render(prev: RenderSnapshot | null, curr: RenderSnapshot, alpha: number): void {
    this.assertInitialized();
    const worldLayer = this.worldLayer!;
    const screenLayer = this.screenLayer!;

    // 1. Apply interpolated camera transform to worldLayer
    const cam = interpolateCamera(prev?.camera ?? null, curr.camera, alpha);
    worldLayer.position.set(this.viewport.width * 0.5, this.viewport.height * 0.5);
    worldLayer.scale.set(cam.zoom, cam.zoom);
    worldLayer.rotation = -cam.rotation;
    worldLayer.pivot.set(cam.x, cam.y);

    // 2. Index previous snapshot items by entityId for O(1) lookup
    const prevById = new Map<string, RenderItem>();
    if (prev) {
      for (const item of prev.items) {
        prevById.set(item.entityId, item);
      }
    }

    // 3. Reconcile active items in exact snapshot order
    const seen = new Set<string>();
    let worldIdx = 0;
    let screenIdx = 0;

    for (const rawCurr of curr.items) {
      const item = interpolateRenderItem(prevById.get(rawCurr.entityId), rawCurr, alpha);
      seen.add(item.entityId);

      let entry = this.objects.get(item.entityId);
      const needsRecreate =
        !entry ||
        entry.kind !== item.kind ||
        (item.kind === "text" && entry.mode !== item.mode) ||
        (item.kind === "sprite" && entry.hasNineSlice !== (item.nineSlice !== undefined));

      if (needsRecreate) {
        if (entry) {
          entry.displayObject.parent?.removeChild(entry.displayObject);
          entry.displayObject.destroy();
        }
        entry = this.createEntry(item);
        this.objects.set(item.entityId, entry);
      }

      this.updateEntry(entry!, item);

      const targetLayer = item.space === "world" ? worldLayer : screenLayer;
      const targetIndex = item.space === "world" ? worldIdx++ : screenIdx++;

      if (entry!.displayObject.parent !== targetLayer) {
        entry!.displayObject.parent?.removeChild(entry!.displayObject);
        targetLayer.addChildAt(
          entry!.displayObject,
          Math.min(targetIndex, targetLayer.children.length),
        );
        entry!.space = item.space;
      } else if (targetLayer.getChildIndex(entry!.displayObject) !== targetIndex) {
        targetLayer.setChildIndex(
          entry!.displayObject,
          Math.min(targetIndex, targetLayer.children.length - 1),
        );
      }
    }

    // 4. Destroy stale display objects
    for (const [entityId, entry] of this.objects) {
      if (!seen.has(entityId)) {
        entry.displayObject.parent?.removeChild(entry.displayObject);
        entry.displayObject.destroy();
        this.objects.delete(entityId);
      }
    }

    // 5. Explicitly flush frame to GPU so static Edit Mode and manual stepping paint immediately
    this.app!.renderer.render(this.app!.stage);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const entry of this.objects.values()) {
      entry.displayObject.destroy();
    }
    this.objects.clear();

    for (const sub of this.subTextures.values()) {
      sub.destroy(false);
    }
    this.subTextures.clear();
    this.textures.clear();
    this.fontFamilies.clear();

    if (this.app) {
      this.app.destroy(true);
      this.app = null;
    }
    this.stageRoot = null;
    this.worldLayer = null;
    this.screenLayer = null;
  }

  private assertInitialized(): void {
    if (!this.app || !this.worldLayer || !this.screenLayer) {
      throw new Error("AssetRenderManager must be initialized via init() before use");
    }
  }

  private resolveDpr(): number {
    const nativeDpr =
      typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
        ? window.devicePixelRatio || 1
        : 1;
    return this.maxDpr !== undefined ? Math.min(nativeDpr, this.maxDpr) : nativeDpr;
  }

  private resolveTexture(assetId: string, entityId: string): Texture {
    const tex = this.textures.get(assetId);
    if (!tex) {
      throw new MissingAssetError(assetId, `texture not loaded for entity "${entityId}"`);
    }
    return tex;
  }

  private resolveSpriteTexture(item: SpriteRenderItem): Texture {
    const base = this.resolveTexture(item.assetId, item.entityId);
    if (!item.anim) return base;

    const { x, y, w, h } = item.anim.frameRect;
    const key = `${item.assetId}:${x},${y},${w},${h}`;
    let sub = this.subTextures.get(key);
    if (!sub) {
      sub = new Texture({
        source: base.source,
        frame: new Rectangle(x, y, w, h),
      });
      this.subTextures.set(key, sub);
    }
    return sub;
  }

  private createEntry(item: RenderItem): ManagedEntry {
    if (item.kind === "sprite") {
      const tex = this.resolveSpriteTexture(item);
      if (item.nineSlice) {
        const ns = new NineSliceSprite({
          texture: tex,
          leftWidth: item.nineSlice.left,
          rightWidth: item.nineSlice.right,
          topHeight: item.nineSlice.top,
          bottomHeight: item.nineSlice.bottom,
          width: item.nineSlice.width,
          height: item.nineSlice.height,
        });
        return {
          kind: "sprite",
          hasNineSlice: true,
          displayObject: ns,
          space: item.space,
          assetId: item.assetId,
        };
      }
      const sp = new Sprite(tex);
      return {
        kind: "sprite",
        hasNineSlice: false,
        displayObject: sp,
        space: item.space,
        assetId: item.assetId,
      };
    }

    if (item.kind === "tilingSprite") {
      const tex = this.resolveTexture(item.assetId, item.entityId);
      const ts = new TilingSprite({
        texture: tex,
        width: item.width,
        height: item.height,
      });
      return {
        kind: "tilingSprite",
        hasNineSlice: false,
        displayObject: ts,
        space: item.space,
        assetId: item.assetId,
      };
    }

    // Text / BitmapText
    if (item.mode === "bitmap") {
      if (!item.fontAssetId || !this.fontFamilies.has(item.fontAssetId)) {
        throw new MissingAssetError(
          item.fontAssetId ?? "",
          `bitmapFont not loaded for entity "${item.entityId}"`,
        );
      }
      const fontFamily = this.fontFamilies.get(item.fontAssetId)!;
      const bt = new BitmapText({
        text: item.text,
        style: {
          fontFamily,
          fontSize: item.style.fontSize,
          fill: item.style.fill,
          align: item.style.align ?? "left",
        },
      });
      return {
        kind: "text",
        mode: "bitmap",
        hasNineSlice: false,
        displayObject: bt,
        space: item.space,
        lastStyleKey: buildTextStyleKey(item.style, fontFamily),
      };
    }

    const family = item.fontAssetId ? this.fontFamilies.get(item.fontAssetId) : undefined;
    const txt = new Text({
      text: item.text,
      style: toPixiTextStyle(item.style, family),
    });
    return {
      kind: "text",
      mode: "standard",
      hasNineSlice: false,
      displayObject: txt,
      space: item.space,
      lastStyleKey: buildTextStyleKey(item.style, family),
    };
  }

  private updateEntry(entry: ManagedEntry, item: RenderItem): void {
    const obj = entry.displayObject;
    obj.position.set(item.x, item.y);
    obj.rotation = item.rotation;
    obj.scale.set(item.scaleX, item.scaleY);
    obj.skew.set(item.skewX, item.skewY);
    obj.pivot.set(item.pivotX, item.pivotY);
    obj.alpha = item.alpha;
    obj.tint = item.tint;
    obj.visible = item.visible;

    if (item.kind === "sprite") {
      this.updateSprite(entry, item);
    } else if (item.kind === "tilingSprite") {
      this.updateTilingSprite(entry, item);
    } else {
      this.updateText(entry, item);
    }
  }

  private updateSprite(entry: ManagedEntry, item: SpriteRenderItem): void {
    const frameKey = item.anim
      ? `${item.assetId}:${item.anim.frameRect.x},${item.anim.frameRect.y},${item.anim.frameRect.w},${item.anim.frameRect.h}`
      : item.assetId;

    if (entry.lastFrameRectKey !== frameKey || entry.assetId !== item.assetId) {
      const tex = this.resolveSpriteTexture(item);
      (entry.displayObject as Sprite | NineSliceSprite).texture = tex;
      entry.assetId = item.assetId;
      entry.lastFrameRectKey = frameKey;
    }

    if (item.nineSlice && entry.displayObject instanceof NineSliceSprite) {
      entry.displayObject.leftWidth = item.nineSlice.left;
      entry.displayObject.rightWidth = item.nineSlice.right;
      entry.displayObject.topHeight = item.nineSlice.top;
      entry.displayObject.bottomHeight = item.nineSlice.bottom;
      entry.displayObject.width = item.nineSlice.width;
      entry.displayObject.height = item.nineSlice.height;
    } else if (entry.displayObject instanceof Sprite) {
      entry.displayObject.anchor.set(item.anchorX, item.anchorY);
    }
  }

  private updateTilingSprite(entry: ManagedEntry, item: TilingSpriteRenderItem): void {
    const ts = entry.displayObject as TilingSprite;
    if (entry.assetId !== item.assetId) {
      ts.texture = this.resolveTexture(item.assetId, item.entityId);
      entry.assetId = item.assetId;
    }
    ts.anchor.set(item.anchorX, item.anchorY);
    ts.width = item.width;
    ts.height = item.height;
    ts.tilePosition.set(item.tilePositionX, item.tilePositionY);
    ts.tileScale.set(item.tileScaleX, item.tileScaleY);
    ts.tileTransform.rotation = item.tileRotation;
  }

  private updateText(entry: ManagedEntry, item: TextRenderItem): void {
    if (item.mode === "bitmap" && entry.displayObject instanceof BitmapText) {
      const bt = entry.displayObject;
      bt.anchor.set(item.anchorX, item.anchorY);
      if (bt.text !== item.text) bt.text = item.text;
      const family = item.fontAssetId ? this.fontFamilies.get(item.fontAssetId) : undefined;
      const key = buildTextStyleKey(item.style, family);
      if (entry.lastStyleKey !== key) {
        bt.style = {
          fontFamily: family ?? item.style.fontFamily ?? "sans-serif",
          fontSize: item.style.fontSize,
          fill: item.style.fill,
          align: item.style.align ?? "left",
        };
        entry.lastStyleKey = key;
      }
      return;
    }

    if (entry.displayObject instanceof Text) {
      const txt = entry.displayObject;
      txt.anchor.set(item.anchorX, item.anchorY);
      if (txt.text !== item.text) txt.text = item.text;
      const family = item.fontAssetId ? this.fontFamilies.get(item.fontAssetId) : undefined;
      const key = buildTextStyleKey(item.style, family);
      if (entry.lastStyleKey !== key) {
        txt.style = toPixiTextStyle(item.style, family);
        entry.lastStyleKey = key;
      }
    }
  }
}
