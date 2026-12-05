import RAPIER from "@dimforge/rapier2d-compat";
import type {
  CollisionEvent,
  Entity,
  PhysicsAdapter,
  RaycastHit,
} from "@tripleu/runtime";

export interface RapierPhysicsOptions {
  readonly gravity?: { readonly x: number; readonly y: number };
  readonly pixelsPerMeter?: number;
  readonly lockRotations?: boolean;
}

interface RapierEntityEntry {
  readonly entityId: string;
  readonly bodyHandle: number;
  readonly colliderHandle: number;
  readonly isStatic: boolean;
  readonly isTrigger: boolean;
  readonly layer: number;
  readonly mask: number;
  active: boolean;
  lastSyncedX: number;
  lastSyncedY: number;
}

interface ActivePair {
  readonly entityA: string;
  readonly entityB: string;
  readonly isTrigger: boolean;
}

let rapierInitPromise: Promise<void> | null = null;

function ensureRapierInitialized(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

function packCollisionGroups(layer: number, mask: number): number {
  return (((layer & 0xffff) << 16) | (mask & 0xffff)) >>> 0;
}

function canonicalPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

function pairKey(a: string, b: string): string {
  return `${a}\0${b}`;
}

export class RapierPhysicsAdapter implements PhysicsAdapter {
  private readonly ppm: number;
  private readonly lockRotations: boolean;
  private readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;
  private readonly entries = new Map<string, RapierEntityEntry>();
  private readonly entityIdByCollider = new Map<number, string>();
  private readonly activePairs = new Map<string, ActivePair>();
  private disposed = false;

  private constructor(options?: RapierPhysicsOptions) {
    const ppm = options?.pixelsPerMeter ?? 50;
    if (!Number.isFinite(ppm) || ppm <= 0) {
      throw new RangeError(
        `RapierPhysicsAdapter pixelsPerMeter must be a positive finite number, received ${String(ppm)}`,
      );
    }
    this.ppm = ppm;
    this.lockRotations = options?.lockRotations ?? true;

    const gx = (options?.gravity?.x ?? 0) / this.ppm;
    const gy = (options?.gravity?.y ?? 0) / this.ppm;
    this.world = new RAPIER.World({ x: gx, y: gy });
    this.eventQueue = new RAPIER.EventQueue(true);
  }

  static async create(options?: RapierPhysicsOptions): Promise<RapierPhysicsAdapter> {
    await ensureRapierInitialized();
    return new RapierPhysicsAdapter(options);
  }

  registerEntity(entity: Entity): void {
    this.assertNotDisposed();
    if (!entity.collider) return;

    if (this.entries.has(entity.id)) {
      this.unregisterEntity(entity.id);
    }

    const col = entity.collider;
    const w = entity.getWorldTransform();
    const isStatic = col.isStatic === true;

    let colliderDesc: RAPIER.ColliderDesc;
    if (col.shape === "box") {
      if (
        typeof col.width !== "number" ||
        !Number.isFinite(col.width) ||
        col.width <= 0 ||
        typeof col.height !== "number" ||
        !Number.isFinite(col.height) ||
        col.height <= 0
      ) {
        throw new RangeError(
          `Entity "${entity.id}" box collider requires positive finite width and height`,
        );
      }
      const hx = (col.width * Math.abs(w.scaleX)) / (2 * this.ppm);
      const hy = (col.height * Math.abs(w.scaleY)) / (2 * this.ppm);
      colliderDesc = RAPIER.ColliderDesc.cuboid(hx, hy);
    } else {
      if (
        typeof col.radius !== "number" ||
        !Number.isFinite(col.radius) ||
        col.radius <= 0
      ) {
        throw new RangeError(
          `Entity "${entity.id}" circle collider requires a positive finite radius`,
        );
      }
      const r =
        (col.radius * Math.max(Math.abs(w.scaleX), Math.abs(w.scaleY))) / this.ppm;
      colliderDesc = RAPIER.ColliderDesc.ball(r);
    }

    const bodyDesc = isStatic
      ? RAPIER.RigidBodyDesc.fixed()
      : RAPIER.RigidBodyDesc.dynamic();
    bodyDesc.setTranslation(w.x / this.ppm, w.y / this.ppm);
    if (this.lockRotations && !isStatic) {
      bodyDesc.lockRotations();
    }

    const body = this.world.createRigidBody(bodyDesc);

    colliderDesc
      .setSensor(col.isTrigger)
      .setCollisionGroups(packCollisionGroups(col.layer, col.mask))
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
      .setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL);

    const collider = this.world.createCollider(colliderDesc, body);
    const active = entity.enabled && !entity.pendingDestroy;
    body.setEnabled(active);

    const entry: RapierEntityEntry = {
      entityId: entity.id,
      bodyHandle: body.handle,
      colliderHandle: collider.handle,
      isStatic,
      isTrigger: col.isTrigger,
      layer: col.layer,
      mask: col.mask,
      active,
      lastSyncedX: w.x,
      lastSyncedY: w.y,
    };

    this.entries.set(entity.id, entry);
    this.entityIdByCollider.set(collider.handle, entity.id);
  }

  unregisterEntity(entityId: string): void {
    this.assertNotDisposed();
    const entry = this.entries.get(entityId);
    if (!entry) return;

    this.entries.delete(entityId);
    this.entityIdByCollider.delete(entry.colliderHandle);

    const body = this.world.getRigidBody(entry.bodyHandle);
    if (body) {
      this.world.removeRigidBody(body);
    }
  }

  syncToPhysics(entity: Entity): void {
    this.assertNotDisposed();
    if (!entity.collider) {
      this.unregisterEntity(entity.id);
      return;
    }

    let entry = this.entries.get(entity.id);
    if (!entry) {
      this.registerEntity(entity);
      entry = this.entries.get(entity.id);
      if (!entry) return;
    }

    const body = this.world.getRigidBody(entry.bodyHandle);
    if (!body) return;

    const active = entity.enabled && !entity.pendingDestroy;
    if (entry.active !== active) {
      entry.active = active;
      body.setEnabled(active);
    }
    if (!active) return;

    const w = entity.getWorldTransform();
    if (
      Math.abs(w.x - entry.lastSyncedX) > 1e-6 ||
      Math.abs(w.y - entry.lastSyncedY) > 1e-6
    ) {
      body.setTranslation({ x: w.x / this.ppm, y: w.y / this.ppm }, true);
      entry.lastSyncedX = w.x;
      entry.lastSyncedY = w.y;
    }
  }

  setLinearVelocity(entityId: string, vx: number, vy: number): void {
    this.assertNotDisposed();
    const entry = this.entries.get(entityId);
    if (!entry) return;
    const body = this.world.getRigidBody(entry.bodyHandle);
    if (body && !entry.isStatic) {
      body.setLinvel({ x: vx / this.ppm, y: vy / this.ppm }, true);
    }
  }

  applyImpulse(entityId: string, ix: number, iy: number): void {
    this.assertNotDisposed();
    const entry = this.entries.get(entityId);
    if (!entry) return;
    const body = this.world.getRigidBody(entry.bodyHandle);
    if (body && !entry.isStatic) {
      body.applyImpulse({ x: ix / this.ppm, y: iy / this.ppm }, true);
    }
  }

  step(dt: number): readonly CollisionEvent[] {
    this.assertNotDisposed();
    this.world.timestep = dt;
    this.world.step(this.eventQueue);
    // Drain queue to prevent unbounded memory growth
    this.eventQueue.drainCollisionEvents(() => {});

    const currentPairs = new Map<string, ActivePair>();
    const recordPair = (handleA: number, handleB: number): void => {
      const idA = this.entityIdByCollider.get(handleA);
      const idB = this.entityIdByCollider.get(handleB);
      if (!idA || !idB || idA === idB) return;
      const entryA = this.entries.get(idA);
      const entryB = this.entries.get(idB);
      if (!entryA || !entryB || !entryA.active || !entryB.active) return;

      // Mutual layer/mask check
      if ((entryA.layer & entryB.mask) === 0 || (entryB.layer & entryA.mask) === 0) {
        return;
      }

      const [cA, cB] = canonicalPair(idA, idB);
      const key = pairKey(cA, cB);
      if (!currentPairs.has(key)) {
        currentPairs.set(key, {
          entityA: cA,
          entityB: cB,
          isTrigger: entryA.isTrigger || entryB.isTrigger,
        });
      }
    };

    for (const entry of this.entries.values()) {
      if (!entry.active) continue;
      const col = this.world.getCollider(entry.colliderHandle);
      if (!col) continue;

      this.world.contactPairsWith(col, (other) => {
        this.world.contactPair(col, other, (manifold) => {
          if (manifold.numContacts() > 0) {
            recordPair(col.handle, other.handle);
          }
        });
      });

      this.world.intersectionPairsWith(col, (other) => {
        if (this.world.intersectionPair(col, other)) {
          recordPair(col.handle, other.handle);
        }
      });
    }

    const events: CollisionEvent[] = [];

    for (const [key, pair] of currentPairs) {
      if (this.activePairs.has(key)) {
        events.push({
          type: "stay",
          entityA: pair.entityA,
          entityB: pair.entityB,
          isTrigger: pair.isTrigger,
        });
      } else {
        events.push({
          type: "enter",
          entityA: pair.entityA,
          entityB: pair.entityB,
          isTrigger: pair.isTrigger,
        });
      }
    }

    for (const [key, prev] of this.activePairs) {
      if (!currentPairs.has(key)) {
        events.push({
          type: "exit",
          entityA: prev.entityA,
          entityB: prev.entityB,
          isTrigger: prev.isTrigger,
        });
      }
    }

    this.activePairs.clear();
    for (const [key, pair] of currentPairs) {
      this.activePairs.set(key, pair);
    }

    events.sort((a, b) => {
      if (a.entityA !== b.entityA) return a.entityA < b.entityA ? -1 : 1;
      if (a.entityB !== b.entityB) return a.entityB < b.entityB ? -1 : 1;
      return a.type < b.type ? -1 : a.type > b.type ? 1 : 0;
    });

    return events;
  }

  syncFromPhysics(entities: ReadonlyMap<string, Entity>): void {
    this.assertNotDisposed();
    for (const entry of this.entries.values()) {
      if (!entry.active || entry.isStatic) continue;
      const entity = entities.get(entry.entityId);
      if (!entity) continue;
      const body = this.world.getRigidBody(entry.bodyHandle);
      if (!body) continue;

      const t = body.translation();
      const wx = t.x * this.ppm;
      const wy = t.y * this.ppm;
      const dx = wx - entry.lastSyncedX;
      const dy = wy - entry.lastSyncedY;

      if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) {
        entity.transform.x += dx;
        entity.transform.y += dy;
        entry.lastSyncedX = wx;
        entry.lastSyncedY = wy;
      }
    }
  }

  overlapBox(
    x: number,
    y: number,
    w: number,
    h: number,
    mask = 0xffffffff,
  ): readonly string[] {
    this.assertNotDisposed();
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

    const hits = new Set<string>();
    const shape = new RAPIER.Cuboid(
      Math.max(1e-4, w / (2 * this.ppm)),
      Math.max(1e-4, h / (2 * this.ppm)),
    );
    const cx = (x + w * 0.5) / this.ppm;
    const cy = (y + h * 0.5) / this.ppm;

    this.world.intersectionsWithShape({ x: cx, y: cy }, 0, shape, (collider) => {
      const id = this.entityIdByCollider.get(collider.handle);
      if (id) {
        const entry = this.entries.get(id);
        if (entry && entry.active && (entry.layer & mask) !== 0) {
          hits.add(id);
        }
      }
      return true;
    });

    return [...hits].sort();
  }

  overlapCircle(
    x: number,
    y: number,
    radius: number,
    mask = 0xffffffff,
  ): readonly string[] {
    this.assertNotDisposed();
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(radius) ||
      radius < 0
    ) {
      throw new RangeError("overlapCircle radius must be a non-negative finite number");
    }

    const hits = new Set<string>();
    const shape = new RAPIER.Ball(Math.max(1e-4, radius / this.ppm));

    this.world.intersectionsWithShape(
      { x: x / this.ppm, y: y / this.ppm },
      0,
      shape,
      (collider) => {
        const id = this.entityIdByCollider.get(collider.handle);
        if (id) {
          const entry = this.entries.get(id);
          if (entry && entry.active && (entry.layer & mask) !== 0) {
            hits.add(id);
          }
        }
        return true;
      },
    );

    return [...hits].sort();
  }

  raycast(
    x: number,
    y: number,
    dx: number,
    dy: number,
    maxDist: number,
    mask = 0xffffffff,
  ): RaycastHit | null {
    this.assertNotDisposed();
    const len = Math.hypot(dx, dy);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(dx) ||
      !Number.isFinite(dy) ||
      !Number.isFinite(maxDist) ||
      len === 0 ||
      maxDist < 0
    ) {
      throw new RangeError(
        "raycast requires a non-zero direction vector and non-negative maxDist",
      );
    }

    const nx = dx / len;
    const ny = dy / len;
    const ray = new RAPIER.Ray({ x: x / this.ppm, y: y / this.ppm }, { x: nx, y: ny });

    const hit = this.world.castRay(
      ray,
      maxDist / this.ppm,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (collider) => {
        const id = this.entityIdByCollider.get(collider.handle);
        if (!id) return false;
        const entry = this.entries.get(id);
        return entry !== undefined && entry.active && (entry.layer & mask) !== 0;
      },
    );

    if (!hit) return null;
    const entityId = this.entityIdByCollider.get(hit.collider.handle);
    if (!entityId) return null;

    const distance = hit.timeOfImpact * this.ppm;
    return {
      entityId,
      x: x + nx * distance,
      y: y + ny * distance,
      distance,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.entries.clear();
    this.entityIdByCollider.clear();
    this.activePairs.clear();
    this.eventQueue.free();
    this.world.free();
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error("RapierPhysicsAdapter has been disposed");
    }
  }
}
