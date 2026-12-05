# LLD: Optional Rapier 2D Physics (`@tripleu/physics-rapier`)

- **Packages:** `@tripleu/physics-rapier` (`RapierPhysicsAdapter`) & `apps/editor` (conditional Play-in-Editor & Web Export integration)
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-006`](../adrs/ADR-006-physics-adapter-and-export-targets.md)
- **Sibling LLD:** [`10-simple-physics-adapter.md`](10-simple-physics-adapter.md)

---

## 1. Purpose
Provides opt-in full 2D rigid-body physics via `@tripleu/physics-rapier` implementing `@tripleu/runtime`'s `PhysicsAdapter` interface on top of `@dimforge/rapier2d-compat` (WASM). Scripts subscribe to the exact same `physics:enter` / `physics:stay` / `physics:exit` events and `ctx.physics.*` queries as `SimplePhysicsAdapter`, while projects configured with `physics.adapter !== "rapier"` load zero Rapier JS/WASM bytes in both Play-in-Editor and Web Exports.

## 2. Public API Signatures

```ts
// packages/physics-rapier/src/RapierPhysicsAdapter.ts

import type {
  CollisionEvent,
  Entity,
  PhysicsAdapter,
  RaycastHit,
} from "@tripleu/runtime";

export interface RapierPhysicsOptions {
  /** World gravity in pixels/sec² (default: `{ x: 0, y: 0 }` for top-down parity with SimplePhysicsAdapter). */
  readonly gravity?: { readonly x: number; readonly y: number };
  /** Logical pixels per Rapier meter (default: `50`). Must be > 0. */
  readonly pixelsPerMeter?: number;
  /** Lock rigid-body Z-rotation by default (default: `true`). */
  readonly lockRotations?: boolean;
}

export class RapierPhysicsAdapter implements PhysicsAdapter {
  /**
   * Initializes Rapier2D WASM (idempotent across calls) and constructs a new
   * `RapierPhysicsAdapter` backed by an isolated `RAPIER.World`.
   */
  static create(options?: RapierPhysicsOptions): Promise<RapierPhysicsAdapter>;

  registerEntity(entity: Entity): void;
  unregisterEntity(entityId: string): void;
  syncToPhysics(entity: Entity): void;
  step(dt: number): readonly CollisionEvent[];
  syncFromPhysics(entities: ReadonlyMap<string, Entity>): void;

  /** Extra rigid-body helpers (optional for advanced scripts using Rapier directly): */
  setLinearVelocity(entityId: string, vx: number, vy: number): void;
  applyImpulse(entityId: string, ix: number, iy: number): void;

  overlapBox(
    x: number,
    y: number,
    w: number,
    h: number,
    mask?: number,
  ): readonly string[];
  overlapCircle(
    x: number,
    y: number,
    radius: number,
    mask?: number,
  ): readonly string[];
  raycast(
    x: number,
    y: number,
    dx: number,
    dy: number,
    maxDist: number,
    mask?: number,
  ): RaycastHit | null;

  /** Frees underlying Rapier WASM World & EventQueue memory cleanly. */
  dispose(): void;
}
```

```ts
// apps/editor/src/core/PlaySession.ts (v0.7 additions)

export interface PlaySessionOptions {
  // ...existing fields...
  /** Optional pre-created PhysicsAdapter (used when physics.adapter === "rapier"). */
  readonly physicsAdapter?: PhysicsAdapter;
}

/**
 * Conditionally resolves the PhysicsAdapter for Play-in-Editor:
 * - `"none"`   -> NullPhysicsAdapter (zero Rapier import)
 * - `"simple"` -> SimplePhysicsAdapter (zero Rapier import)
 * - `"rapier"` -> dynamically imports `@tripleu/physics-rapier` and awaits `RapierPhysicsAdapter.create()`
 */
export function resolvePlayPhysicsAdapter(
  manifest: ProjectManifest,
): Promise<PhysicsAdapter>;
```

## 3. Data Structures & State
- **Isolated WASM World per Adapter Instance:**
  - Each `RapierPhysicsAdapter` owns its own `RAPIER.World` and `RAPIER.EventQueue(true)` so multiple `Engine` instances can run concurrently in Vitest without shared physics state.
- **Coordinate & Unit Conversion (`pixelsPerMeter`, default `50`):**
  - Pixel `(x, y)` → Rapier meters `(x / ppm, y / ppm)` (note: `+X` right, `+Y` down in both systems).
  - Box collider `(width, height)` → `RAPIER.ColliderDesc.cuboid((width * |scaleX|) / (2 * ppm), (height * |scaleY|) / (2 * ppm))`.
  - Circle collider `(radius)` → `RAPIER.ColliderDesc.ball((radius * max(|scaleX|, |scaleY|)) / ppm)`.
  - Collision groups: 16-bit membership + 16-bit filter packed as `((layer & 0xffff) << 16) | (mask & 0xffff)`, giving mutual layer/mask filtering identical to `SimplePhysicsAdapter`.
- **Body & Handle Maps:**
  - `entriesByEntityId: Map<string, RapierEntityEntry>` holding `{ entityId, bodyHandle, colliderHandle, isStatic, isTrigger, layer, mask, lastSyncedX, lastSyncedY }`.
  - `entityIdByColliderHandle: Map<number, string>` for O(1) lookup from Rapier contact/intersection/query callbacks.
  - `activePairs: Map<string, { entityA: string; entityB: string; isTrigger: boolean }>` tracking active overlaps across ticks to emit exact `enter` → `stay` → `exit` sequences matching `SimplePhysicsAdapter`.
- **Transform Sync Strategy (Script vs. Solver Parity):**
  - In `syncToPhysics(entity)`: if `entity.transform` changed since the last `syncFromPhysics` (e.g. a script moved the entity), teleport the Rapier rigid body to the new world position; disable the body when `!entity.enabled || entity.pendingDestroy`.
  - In `step(dt)`: set `world.timestep = dt`, call `world.step(eventQueue)`, collect all currently overlapping/contacting active collider pairs (via `world.contactPairsWith` & `world.intersectionPairsWith` + `eventQueue.drainCollisionEvents`), diff against `activePairs`, and return lexicographically sorted `CollisionEvent[]` (`entityA < entityB`).
  - In `syncFromPhysics(entities)`: for each non-static, active body whose position changed during `step()`, write `pos.x * ppm` and `pos.y * ppm` back to `entity.transform.x` / `entity.transform.y` and record `lastSyncedX/Y`.
- **Conditional Web Export (`apps/editor/src/core/WebExportPipeline.ts`):**
  - When `manifest.settings.physics.adapter === "rapier"`:
    - `generateWebBootstrapJs` emits `import { RapierPhysicsAdapter } from "@tripleu/physics-rapier"` and `const physicsAdapter = await RapierPhysicsAdapter.create();`.
    - `WebExportResult.rapierExcluded` is `false`.
  - When `manifest.settings.physics.adapter === "simple" | "none"`:
    - Zero `@tripleu/physics-rapier` imports or `.wasm` references are emitted; `rapierExcluded` is `true`.

## 4. Invariants
1. **Zero Rapier bytes when disabled (v0.7 Exit Criterion 2):** `@tripleu/runtime` never imports `@tripleu/physics-rapier`; `apps/editor` only loads it via dynamic `import("@tripleu/physics-rapier")` when `physics.adapter === "rapier"`; web exports for `"simple"` / `"none"` contain zero Rapier references.
2. **Event parity with `SimplePhysicsAdapter` (v0.7 Exit Criterion 1):** Switching `manifest.settings.physics.adapter` between `"simple"` and `"rapier"` delivers identical `physics:enter`, `physics:stay`, and `physics:exit` event types and canonical `entityA < entityB` ordering to user scripts.
3. **Deterministic query ordering:** `overlapBox`, `overlapCircle`, and `raycast` return lexicographically sorted IDs / closest hit matching `SimplePhysicsAdapter` semantics and `mask` filtering.
4. **WASM memory safety:** `dispose()` frees `world.free()` and `eventQueue.free()` idempotently; calling methods after `dispose()` throws `Error`.
5. **Input validation:** Non-positive `pixelsPerMeter`, invalid collider dimensions, or invalid query arguments throw `RangeError` (matching `SimplePhysicsAdapter`).

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `options.pixelsPerMeter <= 0` or non-finite | `RangeError` | `"RapierPhysicsAdapter pixelsPerMeter must be a positive finite number"` |
| Invalid box/circle collider dimensions | `RangeError` | Includes `entity.id` and invalid dimensions |
| Invalid query arguments (`w < 0`, `radius < 0`, zero ray direction) | `RangeError` | Matches `SimplePhysicsAdapter` |
| Calling methods after `dispose()` | `Error` | `"RapierPhysicsAdapter has been disposed"` |

## 6. Example Usage

```ts
const physicsAdapter = await RapierPhysicsAdapter.create({
  gravity: { x: 0, y: 980 },
  pixelsPerMeter: 50,
});

const engine = new Engine({
  manifest, // settings.physics.adapter === "rapier"
  scenes: { [level1.id]: level1 },
  scripts,
  physicsAdapter,
});

engine.events.on("physics:enter", (ev) => {
  // Identical subscription to SimplePhysicsAdapter!
});
```

## 7. Non-Goals
- Joints, soft bodies, fluid simulation, or 3D physics (out of scope for v1.0).
- Cross-platform bit-identical WASM floating-point determinism for rollback netcode (out of scope per ADR-002).

## 8. Acceptance Tests (Vitest)
Colocated in `packages/physics-rapier/src/RapierPhysicsAdapter.test.ts` and `apps/editor/src/core/WebExportPipeline.test.ts`:
- [ ] **v0.7 Exit Criterion 1 (Adapter swap parity):** Identical scene + script subscribing to `physics:enter` / `physics:stay` / `physics:exit` passes with both `SimplePhysicsAdapter` and `RapierPhysicsAdapter`.
- [ ] Solid collisions separate dynamic bodies from static walls (`isStatic: true`) and trigger colliders (`isTrigger: true`) emit overlap events without separation.
- [ ] Mutual layer/mask filtering blocks non-matching pairs.
- [ ] `overlapBox`, `overlapCircle`, and `raycast` return accurate results filtered by `mask`.
- [ ] `unregisterEntity` / `ctx.scenes.destroy()` emits `physics:exit` cleanly and `dispose()` frees WASM resources without errors.
- [ ] **v0.7 Exit Criterion 2 (Zero Rapier bytes when disabled):** `WebExportPipeline` emits zero Rapier imports/references when `physics.adapter` is `"none"` or `"simple"`, and emits `RapierPhysicsAdapter.create()` when `"rapier"`.
- [ ] `resolvePlayPhysicsAdapter` loads `NullPhysicsAdapter` / `SimplePhysicsAdapter` without importing Rapier, and dynamically loads `RapierPhysicsAdapter` when `"rapier"`.
