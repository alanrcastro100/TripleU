import type {
  RenderCamera,
  RenderItem,
  ViewportConfig,
} from "@tripleu/runtime";

export interface ViewportLayout {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly dpr: number;
}

export function clamp01(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Shortest-arc angular interpolation in radians. */
export function lerpAngle(a: number, b: number, t: number): number {
  let diff = (b - a) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/** Per-channel 0xRRGGBB linear color interpolation. */
export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;

  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;

  const r = Math.round(lerp(ar, br, t)) & 0xff;
  const g = Math.round(lerp(ag, bg, t)) & 0xff;
  const bl = Math.round(lerp(ab, bb, t)) & 0xff;

  return (r << 16) | (g << 8) | bl;
}

export function interpolateCamera(
  prev: RenderCamera | null,
  curr: RenderCamera,
  alpha: number,
): RenderCamera {
  if (!prev) return curr;
  const t = clamp01(alpha);
  return {
    x: lerp(prev.x, curr.x, t),
    y: lerp(prev.y, curr.y, t),
    zoom: lerp(prev.zoom, curr.zoom, t),
    rotation: lerpAngle(prev.rotation, curr.rotation, t),
  };
}

export function interpolateRenderItem(
  prev: RenderItem | undefined,
  curr: RenderItem,
  alpha: number,
): RenderItem {
  if (!prev || prev.kind !== curr.kind || prev.space !== curr.space) {
    return curr;
  }

  const t = clamp01(alpha);
  const base = {
    x: lerp(prev.x, curr.x, t),
    y: lerp(prev.y, curr.y, t),
    rotation: lerpAngle(prev.rotation, curr.rotation, t),
    scaleX: lerp(prev.scaleX, curr.scaleX, t),
    scaleY: lerp(prev.scaleY, curr.scaleY, t),
    skewX: lerp(prev.skewX, curr.skewX, t),
    skewY: lerp(prev.skewY, curr.skewY, t),
    pivotX: lerp(prev.pivotX, curr.pivotX, t),
    pivotY: lerp(prev.pivotY, curr.pivotY, t),
    alpha: lerp(prev.alpha, curr.alpha, t),
    tint: lerpColor(prev.tint, curr.tint, t),
  };

  if (curr.kind === "tilingSprite" && prev.kind === "tilingSprite") {
    return {
      ...curr,
      ...base,
      tilePositionX: lerp(prev.tilePositionX, curr.tilePositionX, t),
      tilePositionY: lerp(prev.tilePositionY, curr.tilePositionY, t),
      tileScaleX: lerp(prev.tileScaleX, curr.tileScaleX, t),
      tileScaleY: lerp(prev.tileScaleY, curr.tileScaleY, t),
      tileRotation: lerpAngle(prev.tileRotation, curr.tileRotation, t),
    };
  }

  return {
    ...curr,
    ...base,
  };
}

export function computeViewportLayout(
  viewport: ViewportConfig,
  containerWidth: number,
  containerHeight: number,
  dpr = 1,
): ViewportLayout {
  if (
    !Number.isFinite(containerWidth) ||
    containerWidth <= 0 ||
    !Number.isFinite(containerHeight) ||
    containerHeight <= 0
  ) {
    throw new RangeError("Container dimensions must be positive finite numbers");
  }
  if (!Number.isFinite(dpr) || dpr <= 0) {
    throw new RangeError("DPR must be a positive finite number");
  }

  let scaleX: number;
  let scaleY: number;
  let offsetX: number;
  let offsetY: number;

  if (viewport.scaleMode === "stretch") {
    scaleX = containerWidth / viewport.width;
    scaleY = containerHeight / viewport.height;
    offsetX = 0;
    offsetY = 0;
  } else if (viewport.scaleMode === "integer") {
    const rawScale = Math.min(
      containerWidth / viewport.width,
      containerHeight / viewport.height,
    );
    const scale = rawScale >= 1 ? Math.floor(rawScale) : rawScale;
    scaleX = scale;
    scaleY = scale;
    offsetX = (containerWidth - viewport.width * scale) * 0.5;
    offsetY = (containerHeight - viewport.height * scale) * 0.5;
  } else {
    // letterbox
    const scale = Math.min(
      containerWidth / viewport.width,
      containerHeight / viewport.height,
    );
    scaleX = scale;
    scaleY = scale;
    offsetX = (containerWidth - viewport.width * scale) * 0.5;
    offsetY = (containerHeight - viewport.height * scale) * 0.5;
  }

  return {
    scaleX,
    scaleY,
    offsetX,
    offsetY,
    canvasWidth: containerWidth,
    canvasHeight: containerHeight,
    dpr,
  };
}

export function containerToViewport(
  localX: number,
  localY: number,
  layout: ViewportLayout,
): { readonly x: number; readonly y: number } {
  return {
    x: (localX - layout.offsetX) / layout.scaleX,
    y: (localY - layout.offsetY) / layout.scaleY,
  };
}
