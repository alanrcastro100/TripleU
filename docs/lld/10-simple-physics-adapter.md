# LLD: `SimplePhysicsAdapter`

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-006`](../adrs/ADR-006-physics-adapter-and-export-targets.md)

---

## 1. Purpose
`SimplePhysicsAdapter` is the built-in, zero-dependency implementation of `PhysicsAdapter` inside `@tripleu/runtime`. It provides deterministic 2D axis-aligned box (`box`) and circle (`circle`) overlap detection, 32-bit layer/mask filtering, trigger vs. solid MTV separation, `physics:enter` / `physics:stay` / `physics:exit` event generation, and spatial queries (`overlapBox`, `overlapCircle`, `raycast`) without WASM overhead.

## 2. Public API Signatures

```ts
// packages/runtime/src/physics/SimplePhysicsAdapter.ts

import type { CollisionEvent, PhysicsAdapter } from "../platform/adapters.js";
import type { Entity } from "../scene/Entity.js";
import type { RaycastHit } from "../scripting/ScriptContext.js";

export interface SimplePhysicsOptions {
  /** Spatial hash cell size in logical pixels (default: 128). Must be > 0. */
  readonly cellSize?: number;
}

export class SimplePhysicsAdapter implements PhysicsAdapter {
  constructor(options?: SimplePhysicsOptions);

  /** Registers an Entity (no-op if `entity.collider === null`). */
  registerEntity(entity: Entity): void;

  /** Unregisters an Entity by ID and queues `exit` events for its active pairs on next step. */
  unregisterEntity(entityId: string): void;

  /** Updates cached world-space collider geometry from `entity.getWorldTransform()`. */
  syncToPhysics(entity: Entity): void;

  /**
   * Runs broad-phase + narrow-phase overlap detection, applies solid MTV
   * separation adjustments to internal body positions, and returns deterministically
   * ordered `CollisionEvent[]` (`enter` / `stay` / `exit`).
   */
  step(dt: number): readonly CollisionEvent[];

  /**
   * Writes solid separation offsets computed during `step()` back to each affected
   * entity's local `transform.x` / `transform.y`.
   */
  syncFromPhysics(entities: ReadonlyMap<string, Entity>): void;

  /**
   * Returns lexicographically sorted entity IDs whose colliders overlap the
   * world-space rectangle `[x, x + w] × [y, y + h]` and match `mask` (default `0xffffffff`).
   */
  overlapBox(
    x: number,
    y: number,
    w: number,
    h: number,
    mask?: number,
  ): readonly string[];

  /**
   * Returns lexicographically sorted entity IDs whose colliders overlap the
   * world-space circle centered at `(x, y)` with `radius` and match `mask` (default `0xffffffff`).
   */
  overlapCircle(
    x: number,
    y: number,
    radius: number,
    mask?: number,
  ): readonly string[];

  /**
   * Casts a ray from `(x, y)` along `(dx, dy)` up to `maxDist`, returning the
   * closest matching `RaycastHit` (tie-broken by lexicographical `entityId`) or `null`.
   */
  raycast(
    x: number,
    y: number,
    dx: number,
    dy: number,
    maxDist: number,
    mask?: number,
  ): RaycastHit | null;

  /** Clears all registered bodies, spatial hash cells, and active pair state. */
  dispose(): void;
}
```

### Contract Note (`ColliderConfig`)
To let solid walls/obstacles remain immovable during solid MTV separation, `ColliderConfig` gains an optional `isStatic?: boolean` flag (default `false`):
```ts
export interface ColliderConfig {
  shape: "box" | "circle";
  width?: number;
  height?: number;
  radius?: number;
  isTrigger: boolean;
  isStatic?: boolean; // Default: false (movable)
  layer: number;
  mask: number;
}
```
*(When implemented, `docs/01-contracts.md` and `packages/runtime/src/scene/Entity.ts` will be updated in the same change per Core Invariant 5.)*

## 3. Data Structures & State
- **Body table (`bodies: Map<string, PhysicsBody>`):**
  - Stores `{ entityId, shape, cx, cy, halfW, halfH, radius, isTrigger, isStatic, layer, mask, active, pendingDx, pendingDy }`.
  - World-space center `(cx, cy)` comes from `entity.getWorldTransform()`.
  - `"box"` uses `halfW = (width * Math.abs(worldScaleX)) / 2`, `halfH = (height * Math.abs(worldScaleY)) / 2`. Rotation is ignored (axis-aligned bounding box).
  - `"circle"` uses `radius = collider.radius * Math.max(Math.abs(worldScaleX), Math.abs(worldScaleY))`.
  - `active` mirrors `entity.enabled && !entity.pendingDestroy`.
- **Broad-phase spatial hash (`Map<string, string[]>`):**
  - Rebuilt per `step()` over active bodies from their AABB bounds (`minCellX..maxCellX`, `minCellY..maxCellY`) using `cellSize` (default `128`).
  - Candidate pairs are deduplicated via canonical key `${a}\0${b}` where `a < b` lexicographically.
- **Active pair tracking (`activePairs: Map<string, ActivePair>`):**
  - Tracks `{ entityA, entityB, isTrigger }` from the previous tick.
  - Compared against `currentPairs` in `step(dt)`:
    - In `currentPairs` only → `"enter"`
    - In both `activePairs` and `currentPairs` → `"stay"`
    - In `activePairs` only (including unregistered or disabled entities) → `"exit"`
- **Narrow-phase geometry & MTV separation:**
  - **Box–Box:** Separating axis check on X and Y; MTV pushes along the axis of minimum penetration (tie-break: X axis).
  - **Circle–Circle:** Distance squared vs. `(rA + rB)²`; MTV along normalized center-to-center vector (if centers coincide at `(0, 0)`, deterministic fallback normal `(1, 0)`).
  - **Box–Circle:** Closest point on AABB to circle center; if inside AABB, pushes out along nearest box face; otherwise pushes along normal from closest point to circle center.
  - **Separation weights:**
    - Either body has `isTrigger === true` → no separation.
    - Both `isStatic === true` → no separation.
    - One `isStatic === true`, one dynamic → 100% of MTV applied to the dynamic body.
    - Both dynamic → 50% / 50% split (`-mtv/2` to A, `+mtv/2` to B).
- **`Engine` Phase 5 wiring:**
  - When `manifest.settings.physics.adapter === "simple"` and no custom `physicsAdapter` is passed in `EngineOptions`, `Engine` instantiates `new SimplePhysicsAdapter()`.
  - During Phase 5:
    1. Traverse active `Entity` nodes → `physicsAdapter.syncToPhysics(entity)` (and collect `Map<string, Entity>`).
    2. `const collisions = physicsAdapter.step(dt)`.
    3. `physicsAdapter.syncFromPhysics(entityMap)`.
    4. Emit `physics:enter` / `physics:stay` / `physics:exit` on `EventBus` for each event in `collisions`.

## 4. Invariants
1. **Determinism:** Candidate pairs, MTV resolution order, `CollisionEvent[]` output, and query results are strictly sorted by lexicographical `entityId` (`entityA < entityB`). Identical inputs produce identical positions and event streams across runs.
2. **Mutual layer/mask filtering:** Pair `(A, B)` interacts if and only if `((A.layer & B.mask) !== 0) && ((B.layer & A.mask) !== 0)` — matching Rapier2D's collision groups so v0.7 `@tripleu/physics-rapier` behaves identically.
3. **Query mask filtering:** `overlapBox`, `overlapCircle`, and `raycast` test entities where `body.active && (body.layer & mask) !== 0` (with `mask` defaulting to `0xffffffff`).
4. **Canonical pair orientation:** Every `CollisionEvent` satisfies `entityA < entityB` lexicographically.
5. **Clean exit on disable/destroy:** Disabling (`enabled = false`) or unregistering an entity emits a single `physics:exit` event on the next `step()` for every pair it was overlapping.
6. **Zero external dependencies:** Pure TypeScript inside `@tripleu/runtime`.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `options.cellSize <= 0` or non-finite | `RangeError` | `"SimplePhysicsAdapter cellSize must be a positive finite number"` |
| `registerEntity` / `syncToPhysics` with `shape === "box"` and missing/non-positive `width` or `height` | `RangeError` | Includes `entity.id` and invalid dimensions |
| `registerEntity` / `syncToPhysics` with `shape === "circle"` and missing/non-positive `radius` | `RangeError` | Includes `entity.id` and invalid radius |
| `overlapBox` with `w < 0` or `h < 0` or non-finite inputs | `RangeError` | `"overlapBox dimensions must be non-negative finite numbers"` |
| `overlapCircle` with `radius < 0` or non-finite inputs | `RangeError` | `"overlapCircle radius must be a non-negative finite number"` |
| `raycast` with `(dx === 0 && dy === 0)` or `maxDist < 0` | `RangeError` | `"raycast requires a non-zero direction vector and non-negative maxDist"` |

## 6. Example Usage

```ts
const engine = new Engine({
  manifest, // settings.physics.adapter === "simple"
  scenes: { [level1.id]: level1 },
  scripts,
});

// Inside a Script:
onReady(ctx: ScriptContext) {
  ctx.events.on<CollisionEvent>("physics:enter", (ev) => {
    if (ev.isTrigger) {
      ctx.audio.play(Assets.audio.coin, { bus: "sfx" });
    }
  });
}

onTick(_dt: number, ctx: ScriptContext) {
  const hit = ctx.physics.raycast(this.node.transform.x, this.node.transform.y, 1, 0, 200, 0b10);
  if (hit) {
    // React to closest obstacle on layer 2
  }
}
```

## 7. Non-Goals
- Rigid-body dynamics (velocity, gravity, mass, friction, restitution, rotational torque, joints) — provided by optional `@tripleu/physics-rapier` in v0.7.
- Rotated OBBs or arbitrary convex polygons (box colliders are strictly axis-aligned).
- Continuous collision detection (CCD) tunneling prevention for extreme speeds.

## 8. Acceptance Tests (Vitest)
Colocated in `packages/runtime/src/physics/SimplePhysicsAdapter.test.ts`:
- [ ] Detects Box–Box, Circle–Circle, and Box–Circle overlaps and emits exact `enter` → `stay` → `exit` sequence across ticks.
- [ ] Enforces mutual 32-bit `layer` / `mask` filtering (non-matching pairs produce no events and no separation).
- [ ] Trigger colliders (`isTrigger: true`) emit `CollisionEvent` with `isTrigger: true` and apply zero position separation.
- [ ] Solid colliders (`isTrigger: false`) separate via MTV: 50/50 split for two dynamic bodies, 100% on dynamic body when paired with `isStatic: true`.
- [ ] Unregistering or disabling an overlapping entity emits `physics:exit` on the next `step()`.
- [ ] `overlapBox` and `overlapCircle` return lexicographically sorted matching entity IDs filtered by `mask`.
- [ ] `raycast` hits both boxes and circles, returns the closest `RaycastHit` with accurate `(x, y, distance)`, respects `maxDist` and `mask`, and returns `null` on miss.
- [ ] Determinism: 500 entities stepping in `SimplePhysicsAdapter` produce byte-identical `CollisionEvent[]` and transforms across repeated runs.
- [ ] Invalid collider configs or query arguments throw `RangeError`.
