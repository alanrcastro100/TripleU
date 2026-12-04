import type { CollisionEvent, PhysicsAdapter } from "../platform/adapters.js";
import type { ColliderConfig, Entity } from "../scene/Entity.js";
import type { RaycastHit } from "../scripting/ScriptContext.js";

export interface SimplePhysicsOptions {
  /** Spatial hash cell size in logical pixels (default: 128). Must be > 0. */
  readonly cellSize?: number;
}

interface PhysicsBody {
  readonly entityId: string;
  shape: "box" | "circle";
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  radius: number;
  isTrigger: boolean;
  isStatic: boolean;
  layer: number;
  mask: number;
  active: boolean;
  pendingDx: number;
  pendingDy: number;
}

interface ActivePair {
  readonly entityA: string;
  readonly entityB: string;
  readonly isTrigger: boolean;
}

interface OverlapResult {
  readonly hit: boolean;
  /** Minimum translation vector pointing from A toward B (push A by -mtv, B by +mtv). */
  readonly mtvX: number;
  readonly mtvY: number;
}

function validateCollider(entityId: string, c: ColliderConfig): void {
  if (c.shape === "box") {
    if (
      c.width === undefined ||
      c.height === undefined ||
      !Number.isFinite(c.width) ||
      !Number.isFinite(c.height) ||
      c.width <= 0 ||
      c.height <= 0
    ) {
      throw new RangeError(
        `Entity "${entityId}" box collider requires positive finite width and height`,
      );
    }
  } else if (c.shape === "circle") {
    if (c.radius === undefined || !Number.isFinite(c.radius) || c.radius <= 0) {
      throw new RangeError(
        `Entity "${entityId}" circle collider requires a positive finite radius`,
      );
    }
  }
}

function pairKey(a: string, b: string): string {
  return `${a}\0${b}`;
}

function computeOverlap(a: PhysicsBody, b: PhysicsBody): OverlapResult {
  if (a.shape === "box" && b.shape === "box") {
    const dx = b.cx - a.cx;
    const px = a.halfW + b.halfW - Math.abs(dx);
    if (px <= 0) return { hit: false, mtvX: 0, mtvY: 0 };

    const dy = b.cy - a.cy;
    const py = a.halfH + b.halfH - Math.abs(dy);
    if (py <= 0) return { hit: false, mtvX: 0, mtvY: 0 };

    if (px <= py) {
      const sign = dx < 0 ? -1 : 1;
      return { hit: true, mtvX: sign * px, mtvY: 0 };
    }
    const sign = dy < 0 ? -1 : 1;
    return { hit: true, mtvX: 0, mtvY: sign * py };
  }

  if (a.shape === "circle" && b.shape === "circle") {
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;
    const sumR = a.radius + b.radius;
    const distSq = dx * dx + dy * dy;
    if (distSq >= sumR * sumR) return { hit: false, mtvX: 0, mtvY: 0 };

    const dist = Math.sqrt(distSq);
    if (dist === 0) {
      return { hit: true, mtvX: sumR, mtvY: 0 };
    }
    const pen = sumR - dist;
    return { hit: true, mtvX: (dx / dist) * pen, mtvY: (dy / dist) * pen };
  }

  // Box vs Circle (normalize so box is first, flip MTV if circle was A)
  const boxIsA = a.shape === "box";
  const box = boxIsA ? a : b;
  const circle = boxIsA ? b : a;

  const closestX = Math.max(box.cx - box.halfW, Math.min(circle.cx, box.cx + box.halfW));
  const closestY = Math.max(box.cy - box.halfH, Math.min(circle.cy, box.cy + box.halfH));

  const dx = circle.cx - closestX;
  const dy = circle.cy - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= circle.radius * circle.radius) {
    return { hit: false, mtvX: 0, mtvY: 0 };
  }

  let mtvX: number;
  let mtvY: number;

  if (distSq > 0) {
    const dist = Math.sqrt(distSq);
    const pen = circle.radius - dist;
    mtvX = (dx / dist) * pen;
    mtvY = (dy / dist) * pen;
  } else {
    // Circle center is inside the box: push out along nearest face
    const leftPen = circle.cx - (box.cx - box.halfW);
    const rightPen = box.cx + box.halfW - circle.cx;
    const topPen = circle.cy - (box.cy - box.halfH);
    const bottomPen = box.cy + box.halfH - circle.cy;
    const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);

    if (minPen === leftPen) {
      mtvX = -(leftPen + circle.radius);
      mtvY = 0;
    } else if (minPen === rightPen) {
      mtvX = rightPen + circle.radius;
      mtvY = 0;
    } else if (minPen === topPen) {
      mtvX = 0;
      mtvY = -(topPen + circle.radius);
    } else {
      mtvX = 0;
      mtvY = bottomPen + circle.radius;
    }
  }

  // mtv currently points from box -> circle. If box is B, flip sign so it points A -> B.
  return boxIsA ? { hit: true, mtvX, mtvY } : { hit: true, mtvX: -mtvX, mtvY: -mtvY };
}

function rayIntersectAabb(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-12) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (minX - ox) * invD;
    let t2 = (maxX - ox) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-12) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (minY - oy) * invD;
    let t2 = (maxY - oy) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

function rayIntersectCircle(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  cx: number,
  cy: number,
  r: number,
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;

  // Origin inside circle -> hit at t = 0
  if (c <= 0) return 0;

  const disc = b * b - 4 * c;
  if (disc < 0) return null;

  const t = (-b - Math.sqrt(disc)) * 0.5;
  return t >= 0 && t <= maxDist ? t : null;
}

export class SimplePhysicsAdapter implements PhysicsAdapter {
  private readonly cellSize: number;
  private readonly bodies = new Map<string, PhysicsBody>();
  private activePairs = new Map<string, ActivePair>();

  constructor(options?: SimplePhysicsOptions) {
    const cellSize = options?.cellSize ?? 128;
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new RangeError("SimplePhysicsAdapter cellSize must be a positive finite number");
    }
    this.cellSize = cellSize;
  }

  registerEntity(entity: Entity): void {
    if (entity.collider === null) return;
    validateCollider(entity.id, entity.collider);
    this.upsertBody(entity);
  }

  unregisterEntity(entityId: string): void {
    this.bodies.delete(entityId);
  }

  syncToPhysics(entity: Entity): void {
    if (entity.collider === null) {
      this.bodies.delete(entity.id);
      return;
    }
    validateCollider(entity.id, entity.collider);
    this.upsertBody(entity);
  }

  step(_dt: number): readonly CollisionEvent[] {
    const activeBodies: PhysicsBody[] = [];
    for (const body of this.bodies.values()) {
      body.pendingDx = 0;
      body.pendingDy = 0;
      if (body.active) {
        activeBodies.push(body);
      }
    }

    // Build spatial hash for broad-phase
    const grid = new Map<string, PhysicsBody[]>();
    const invCell = 1 / this.cellSize;

    for (const body of activeBodies) {
      const extX = body.shape === "box" ? body.halfW : body.radius;
      const extY = body.shape === "box" ? body.halfH : body.radius;
      const minCX = Math.floor((body.cx - extX) * invCell);
      const maxCX = Math.floor((body.cx + extX) * invCell);
      const minCY = Math.floor((body.cy - extY) * invCell);
      const maxCY = Math.floor((body.cy + extY) * invCell);

      for (let cy = minCY; cy <= maxCY; cy++) {
        for (let cx = minCX; cx <= maxCX; cx++) {
          const key = `${cx},${cy}`;
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(body);
        }
      }
    }

    // Deduplicate candidate pairs in canonical order (entityA < entityB)
    const candidatePairs = new Map<string, readonly [PhysicsBody, PhysicsBody]>();
    for (const bucket of grid.values()) {
      const len = bucket.length;
      for (let i = 0; i < len; i++) {
        const b1 = bucket[i]!;
        for (let j = i + 1; j < len; j++) {
          const b2 = bucket[j]!;
          if ((b1.layer & b2.mask) === 0 || (b2.layer & b1.mask) === 0) {
            continue;
          }
          const [first, second] =
            b1.entityId < b2.entityId ? [b1, b2] : [b2, b1];
          const key = pairKey(first.entityId, second.entityId);
          if (!candidatePairs.has(key)) {
            candidatePairs.set(key, [first, second]);
          }
        }
      }
    }

    // Sort candidate pairs deterministically by canonical key
    const sortedKeys = [...candidatePairs.keys()].sort();
    const currentPairs = new Map<string, ActivePair>();

    for (const key of sortedKeys) {
      const [a, b] = candidatePairs.get(key)!;
      const res = computeOverlap(a, b);
      if (!res.hit) continue;

      const isTrigger = a.isTrigger || b.isTrigger;
      currentPairs.set(key, {
        entityA: a.entityId,
        entityB: b.entityId,
        isTrigger,
      });

      if (!isTrigger) {
        if (a.isStatic && b.isStatic) {
          // Both immovable
        } else if (a.isStatic) {
          b.cx += res.mtvX;
          b.cy += res.mtvY;
          b.pendingDx += res.mtvX;
          b.pendingDy += res.mtvY;
        } else if (b.isStatic) {
          a.cx -= res.mtvX;
          a.cy -= res.mtvY;
          a.pendingDx -= res.mtvX;
          a.pendingDy -= res.mtvY;
        } else {
          const halfX = res.mtvX * 0.5;
          const halfY = res.mtvY * 0.5;
          a.cx -= halfX;
          a.cy -= halfY;
          a.pendingDx -= halfX;
          a.pendingDy -= halfY;
          b.cx += halfX;
          b.cy += halfY;
          b.pendingDx += halfX;
          b.pendingDy += halfY;
        }
      }
    }

    const events: CollisionEvent[] = [];

    // enter / stay
    for (const [key, pair] of currentPairs) {
      const type = this.activePairs.has(key) ? "stay" : "enter";
      events.push({
        type,
        entityA: pair.entityA,
        entityB: pair.entityB,
        isTrigger: pair.isTrigger,
      });
    }

    // exit
    for (const [key, prevPair] of this.activePairs) {
      if (!currentPairs.has(key)) {
        events.push({
          type: "exit",
          entityA: prevPair.entityA,
          entityB: prevPair.entityB,
          isTrigger: prevPair.isTrigger,
        });
      }
    }

    this.activePairs = currentPairs;

    // Deterministic event order: entityA asc, entityB asc
    events.sort((e1, e2) => {
      if (e1.entityA !== e2.entityA) return e1.entityA < e2.entityA ? -1 : 1;
      if (e1.entityB !== e2.entityB) return e1.entityB < e2.entityB ? -1 : 1;
      return 0;
    });

    return events;
  }

  syncFromPhysics(entities: ReadonlyMap<string, Entity>): void {
    for (const body of this.bodies.values()) {
      if (body.pendingDx === 0 && body.pendingDy === 0) continue;
      const entity = entities.get(body.entityId);
      if (entity) {
        entity.transform.x += body.pendingDx;
        entity.transform.y += body.pendingDy;
      }
      body.pendingDx = 0;
      body.pendingDy = 0;
    }
  }

  overlapBox(
    x: number,
    y: number,
    w: number,
    h: number,
    mask = 0xffffffff,
  ): readonly string[] {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(w) ||
      !Number.isFinite(h) ||
      w < 0 ||
      h < 0
    ) {
      throw new RangeError("overlapBox dimensions must be non-negative finite numbers");
    }

    const probe: PhysicsBody = {
      entityId: "",
      shape: "box",
      cx: x + w * 0.5,
      cy: y + h * 0.5,
      halfW: w * 0.5,
      halfH: h * 0.5,
      radius: 0,
      isTrigger: true,
      isStatic: true,
      layer: 0xffffffff,
      mask,
      active: true,
      pendingDx: 0,
      pendingDy: 0,
    };

    const hits: string[] = [];
    for (const body of this.bodies.values()) {
      if (!body.active || (body.layer & mask) === 0) continue;
      if (computeOverlap(probe, body).hit) {
        hits.push(body.entityId);
      }
    }
    hits.sort();
    return hits;
  }

  overlapCircle(
    x: number,
    y: number,
    radius: number,
    mask = 0xffffffff,
  ): readonly string[] {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(radius) ||
      radius < 0
    ) {
      throw new RangeError("overlapCircle radius must be a non-negative finite number");
    }

    const probe: PhysicsBody = {
      entityId: "",
      shape: "circle",
      cx: x,
      cy: y,
      halfW: 0,
      halfH: 0,
      radius,
      isTrigger: true,
      isStatic: true,
      layer: 0xffffffff,
      mask,
      active: true,
      pendingDx: 0,
      pendingDy: 0,
    };

    const hits: string[] = [];
    for (const body of this.bodies.values()) {
      if (!body.active || (body.layer & mask) === 0) continue;
      if (computeOverlap(probe, body).hit) {
        hits.push(body.entityId);
      }
    }
    hits.sort();
    return hits;
  }

  raycast(
    x: number,
    y: number,
    dx: number,
    dy: number,
    maxDist: number,
    mask = 0xffffffff,
  ): RaycastHit | null {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(dx) ||
      !Number.isFinite(dy) ||
      !Number.isFinite(maxDist) ||
      (dx === 0 && dy === 0) ||
      maxDist < 0
    ) {
      throw new RangeError(
        "raycast requires a non-zero direction vector and non-negative maxDist",
      );
    }

    const len = Math.hypot(dx, dy);
    const ndx = dx / len;
    const ndy = dy / len;

    let bestDist = Infinity;
    let bestEntityId: string | null = null;

    for (const body of this.bodies.values()) {
      if (!body.active || (body.layer & mask) === 0) continue;

      let dist: number | null;
      if (body.shape === "box") {
        dist = rayIntersectAabb(
          x,
          y,
          ndx,
          ndy,
          maxDist,
          body.cx - body.halfW,
          body.cy - body.halfH,
          body.cx + body.halfW,
          body.cy + body.halfH,
        );
      } else {
        dist = rayIntersectCircle(
          x,
          y,
          ndx,
          ndy,
          maxDist,
          body.cx,
          body.cy,
          body.radius,
        );
      }

      if (dist !== null) {
        if (
          dist < bestDist ||
          (dist === bestDist && (bestEntityId === null || body.entityId < bestEntityId))
        ) {
          bestDist = dist;
          bestEntityId = body.entityId;
        }
      }
    }

    if (bestEntityId === null) return null;

    return {
      entityId: bestEntityId,
      x: x + ndx * bestDist,
      y: y + ndy * bestDist,
      distance: bestDist,
    };
  }

  dispose(): void {
    this.bodies.clear();
    this.activePairs.clear();
  }

  private upsertBody(entity: Entity): void {
    const c = entity.collider!;
    const w = entity.getWorldTransform();
    const scaleX = Math.abs(w.scaleX);
    const scaleY = Math.abs(w.scaleY);

    const halfW = c.shape === "box" ? (c.width! * scaleX) * 0.5 : 0;
    const halfH = c.shape === "box" ? (c.height! * scaleY) * 0.5 : 0;
    const radius = c.shape === "circle" ? c.radius! * Math.max(scaleX, scaleY) : 0;

    const existing = this.bodies.get(entity.id);
    if (existing) {
      existing.shape = c.shape;
      existing.cx = w.x;
      existing.cy = w.y;
      existing.halfW = halfW;
      existing.halfH = halfH;
      existing.radius = radius;
      existing.isTrigger = c.isTrigger;
      existing.isStatic = c.isStatic ?? false;
      existing.layer = c.layer;
      existing.mask = c.mask;
      existing.active = entity.enabled && !entity.pendingDestroy;
      return;
    }

    this.bodies.set(entity.id, {
      entityId: entity.id,
      shape: c.shape,
      cx: w.x,
      cy: w.y,
      halfW,
      halfH,
      radius,
      isTrigger: c.isTrigger,
      isStatic: c.isStatic ?? false,
      layer: c.layer,
      mask: c.mask,
      active: entity.enabled && !entity.pendingDestroy,
      pendingDx: 0,
      pendingDy: 0,
    });
  }
}
