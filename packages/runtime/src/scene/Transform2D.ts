export interface Transform2DData {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  skewY: number;
  anchorX: number;
  anchorY: number;
  pivotX: number;
  pivotY: number;
}

export interface Matrix2D {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}

export interface WorldTransform2D {
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly skewX: number;
  readonly skewY: number;
}

export function composeLocalMatrix(t: Transform2DData): Matrix2D {
  const a = Math.cos(t.rotation + t.skewY) * t.scaleX;
  const b = Math.sin(t.rotation + t.skewY) * t.scaleX;
  const c = -Math.sin(t.rotation - t.skewX) * t.scaleY;
  const d = Math.cos(t.rotation - t.skewX) * t.scaleY;
  const tx = t.x - (t.pivotX * a + t.pivotY * c);
  const ty = t.y - (t.pivotX * b + t.pivotY * d);
  return { a, b, c, d, tx, ty };
}

export function multiplyMatrix2D(parent: Matrix2D, local: Matrix2D): Matrix2D {
  return {
    a: parent.a * local.a + parent.c * local.b,
    b: parent.b * local.a + parent.d * local.b,
    c: parent.a * local.c + parent.c * local.d,
    d: parent.b * local.c + parent.d * local.d,
    tx: parent.a * local.tx + parent.c * local.ty + parent.tx,
    ty: parent.b * local.tx + parent.d * local.ty + parent.ty,
  };
}

export function decomposeMatrix2D(m: Matrix2D): WorldTransform2D {
  let skewX = -Math.atan2(-m.c, m.d);
  let skewY = Math.atan2(m.b, m.a);
  const delta = Math.abs(skewX + skewY);

  let rotation: number;
  if (delta < 1e-5 || Math.abs(Math.PI * 2 - delta) < 1e-5) {
    rotation = skewY;
    skewX = 0;
    skewY = 0;
  } else {
    rotation = 0;
  }

  const scaleX = Math.sqrt(m.a * m.a + m.b * m.b);
  const scaleY = Math.sqrt(m.c * m.c + m.d * m.d);

  return {
    x: m.tx,
    y: m.ty,
    rotation,
    scaleX,
    scaleY,
    skewX,
    skewY,
  };
}

export class Transform2D implements Transform2DData {
  private _x: number;
  private _y: number;
  private _rotation: number;
  private _scaleX: number;
  private _scaleY: number;
  private _skewX: number;
  private _skewY: number;
  private _anchorX: number;
  private _anchorY: number;
  private _pivotX: number;
  private _pivotY: number;
  private readonly onMutate: (() => void) | undefined;

  constructor(init?: Partial<Transform2DData>, onMutate?: () => void) {
    this._x = init?.x ?? 0;
    this._y = init?.y ?? 0;
    this._rotation = init?.rotation ?? 0;
    this._scaleX = init?.scaleX ?? 1;
    this._scaleY = init?.scaleY ?? 1;
    this._skewX = init?.skewX ?? 0;
    this._skewY = init?.skewY ?? 0;
    this._anchorX = init?.anchorX ?? 0.5;
    this._anchorY = init?.anchorY ?? 0.5;
    this._pivotX = init?.pivotX ?? 0;
    this._pivotY = init?.pivotY ?? 0;
    this.onMutate = onMutate;
  }

  get x(): number { return this._x; }
  set x(v: number) { if (this._x !== v) { this._x = v; this.onMutate?.(); } }

  get y(): number { return this._y; }
  set y(v: number) { if (this._y !== v) { this._y = v; this.onMutate?.(); } }

  get rotation(): number { return this._rotation; }
  set rotation(v: number) { if (this._rotation !== v) { this._rotation = v; this.onMutate?.(); } }

  get scaleX(): number { return this._scaleX; }
  set scaleX(v: number) { if (this._scaleX !== v) { this._scaleX = v; this.onMutate?.(); } }

  get scaleY(): number { return this._scaleY; }
  set scaleY(v: number) { if (this._scaleY !== v) { this._scaleY = v; this.onMutate?.(); } }

  get skewX(): number { return this._skewX; }
  set skewX(v: number) { if (this._skewX !== v) { this._skewX = v; this.onMutate?.(); } }

  get skewY(): number { return this._skewY; }
  set skewY(v: number) { if (this._skewY !== v) { this._skewY = v; this.onMutate?.(); } }

  get anchorX(): number { return this._anchorX; }
  set anchorX(v: number) { if (this._anchorX !== v) { this._anchorX = v; this.onMutate?.(); } }

  get anchorY(): number { return this._anchorY; }
  set anchorY(v: number) { if (this._anchorY !== v) { this._anchorY = v; this.onMutate?.(); } }

  get pivotX(): number { return this._pivotX; }
  set pivotX(v: number) { if (this._pivotX !== v) { this._pivotX = v; this.onMutate?.(); } }

  get pivotY(): number { return this._pivotY; }
  set pivotY(v: number) { if (this._pivotY !== v) { this._pivotY = v; this.onMutate?.(); } }

  set(values: Partial<Transform2DData>): void {
    let changed = false;
    if (values.x !== undefined && values.x !== this._x) { this._x = values.x; changed = true; }
    if (values.y !== undefined && values.y !== this._y) { this._y = values.y; changed = true; }
    if (values.rotation !== undefined && values.rotation !== this._rotation) { this._rotation = values.rotation; changed = true; }
    if (values.scaleX !== undefined && values.scaleX !== this._scaleX) { this._scaleX = values.scaleX; changed = true; }
    if (values.scaleY !== undefined && values.scaleY !== this._scaleY) { this._scaleY = values.scaleY; changed = true; }
    if (values.skewX !== undefined && values.skewX !== this._skewX) { this._skewX = values.skewX; changed = true; }
    if (values.skewY !== undefined && values.skewY !== this._skewY) { this._skewY = values.skewY; changed = true; }
    if (values.anchorX !== undefined && values.anchorX !== this._anchorX) { this._anchorX = values.anchorX; changed = true; }
    if (values.anchorY !== undefined && values.anchorY !== this._anchorY) { this._anchorY = values.anchorY; changed = true; }
    if (values.pivotX !== undefined && values.pivotX !== this._pivotX) { this._pivotX = values.pivotX; changed = true; }
    if (values.pivotY !== undefined && values.pivotY !== this._pivotY) { this._pivotY = values.pivotY; changed = true; }
    if (changed) {
      this.onMutate?.();
    }
  }
}
