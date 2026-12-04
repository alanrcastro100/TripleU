import type { EasingName, FrameRect, SpritesheetConfig } from "./types.js";

export function computeFrameRect(
  sheet: SpritesheetConfig,
  frame: number,
  row?: number,
): FrameRect {
  if (!Number.isFinite(sheet.cellWidth) || sheet.cellWidth <= 0) {
    throw new RangeError(`cellWidth must be > 0, received ${String(sheet.cellWidth)}`);
  }
  if (!Number.isFinite(sheet.cellHeight) || sheet.cellHeight <= 0) {
    throw new RangeError(`cellHeight must be > 0, received ${String(sheet.cellHeight)}`);
  }
  if (!Number.isInteger(frame) || frame < 0) {
    throw new RangeError(`frame must be a non-negative integer, received ${String(frame)}`);
  }
  if (row !== undefined && (!Number.isInteger(row) || row < 0)) {
    throw new RangeError(`row must be a non-negative integer, received ${String(row)}`);
  }

  const margin = sheet.margin ?? 0;
  const spacing = sheet.spacing ?? 0;
  if (!Number.isFinite(margin) || margin < 0) {
    throw new RangeError(`margin must be >= 0, received ${String(margin)}`);
  }
  if (!Number.isFinite(spacing) || spacing < 0) {
    throw new RangeError(`spacing must be >= 0, received ${String(spacing)}`);
  }

  let col: number;
  let r: number;
  if (row !== undefined) {
    col = frame;
    r = row;
  } else if (sheet.columns !== undefined && sheet.columns > 0) {
    col = frame % sheet.columns;
    r = Math.floor(frame / sheet.columns);
  } else {
    col = frame;
    r = 0;
  }

  return Object.freeze({
    x: margin + col * (sheet.cellWidth + spacing),
    y: margin + r * (sheet.cellHeight + spacing),
    w: sheet.cellWidth,
    h: sheet.cellHeight,
  });
}

export function evaluateEasing(easing: EasingName, t: number): number {
  const clamped = t <= 0 ? 0 : t >= 1 ? 1 : t;
  switch (easing) {
    case "linear":
      return clamped;
    case "easeIn":
      return clamped * clamped;
    case "easeOut":
      return 1 - (1 - clamped) * (1 - clamped);
    case "easeInOut":
      return clamped < 0.5
        ? 2 * clamped * clamped
        : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
    case "quartIn":
      return clamped * clamped * clamped * clamped;
    case "quartOut":
      return 1 - Math.pow(1 - clamped, 4);
    case "bounce": {
      const n1 = 7.5625;
      const d1 = 2.75;
      if (clamped < 1 / d1) {
        return n1 * clamped * clamped;
      }
      if (clamped < 2 / d1) {
        const t2 = clamped - 1.5 / d1;
        return n1 * t2 * t2 + 0.75;
      }
      if (clamped < 2.5 / d1) {
        const t2 = clamped - 2.25 / d1;
        return n1 * t2 * t2 + 0.9375;
      }
      const t2 = clamped - 2.625 / d1;
      return n1 * t2 * t2 + 0.984375;
    }
  }
}
