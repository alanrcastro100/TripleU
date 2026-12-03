# LLD: Serialization, Platform Adapters & `Engine` Orchestrator

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md), [`ADR-004`](../adrs/ADR-004-asset-uuids-and-generated-keys.md), [`ADR-006`](../adrs/ADR-006-physics-adapter-and-export-targets.md)

---

## 1. Purpose
Specifies the zero-dependency validators/loaders for `.u3proj` and `.u3scene.json`, default headless `StorageAdapter` / `PlatformAdapter` implementations, and the top-level `Engine` facade that wires all v0.1 subsystems into the strict 8-phase tick loop.

## 2. Public API Signatures

```ts
// packages/runtime/src/serialization/errors.ts

export class SchemaValidationError extends Error {
  readonly jsonPath: string; // e.g. "$.root.children[1].transform.x"
  constructor(jsonPath: string, message: string);
}

export class MissingAssetError extends Error {
  readonly assetId: string;
  constructor(assetId: string, context?: string);
}

export class CyclicSceneInstanceError extends Error {
  readonly cycle: readonly string[]; // Ordered scene UUID chain
  constructor(cycle: readonly string[]);
}
```

```ts
// packages/runtime/src/serialization/serializers.ts

export function parseProjectManifest(raw: unknown): ProjectManifest;
export function parseSceneDocument(raw: unknown): SceneDocument;

export interface SceneBuildContext {
  readonly manifest: ProjectManifest;
  readonly scriptHost: ScriptHost;
  /** Scene loader callback (used in v0.4 for SceneInstance resolution). */
  readonly resolveScene?: (sceneId: string) => SceneDocument;
}

/** Instantiates a live Scene node tree from a validated SceneDocument. */
export function buildSceneFromDocument(doc: SceneDocument, ctx: SceneBuildContext): Scene;
```

```ts
// packages/runtime/src/platform/adapters.ts

export class MemoryStorageAdapter implements StorageAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): void;
}

export class HeadlessPlatformAdapter implements PlatformAdapter {
  readonly kind = "headless" as const;
  readonly fullscreen: boolean;
  readonly quitRequested: boolean;
  setFullscreen(enabled: boolean): void;
  requestQuit(): void;
}
```

```ts
// packages/runtime/src/Engine.ts

export interface EngineOptions {
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>; // sceneId -> validated SceneDocument
  readonly scripts?: Readonly<Record<string, ScriptConstructor>>;
  readonly audioBackend?: AudioBackend;      // Default: NullAudioBackend (v0.2+)
  readonly physicsAdapter?: PhysicsAdapter;  // Default: NullPhysicsAdapter
  readonly storageAdapter?: StorageAdapter;  // Default: MemoryStorageAdapter
  readonly platformAdapter?: PlatformAdapter;// Default: HeadlessPlatformAdapter
  readonly logger?: (...args: unknown[]) => void;
}

export class Engine {
  readonly clock: TickRateManager;
  readonly events: EventBus;
  readonly timers: TimerManager;
  readonly input: InputManager;
  readonly scriptHost: ScriptHost;

  get currentScene(): Scene;
  get lastSnapshot(): RenderSnapshot | null;

  constructor(options: EngineOptions);

  /** Loads a registered scene by UUID, resetting active scene state and dynamic ID counter. */
  loadScene(sceneId: string): void;

  /** Registers a listener invoked at the end of every tick (Phase 8) with the new RenderSnapshot. */
  onSnapshot(listener: (snapshot: RenderSnapshot) => void): Unsubscribe;

  /** Host-driven real-time advance (calls clock.advance + 8-phase tick). */
  advance(frameDeltaSec: number): number;

  /** Headless manual stepping (calls clock.stepTicks + 8-phase tick). */
  stepTicks(count: number): readonly RenderSnapshot[];

  /** Deterministic replay runner: resets scene, loads InputFrames, steps N ticks, returns snapshots. */
  runReplay(frames: readonly InputFrame[], tickCount: number): readonly RenderSnapshot[];

  /** Cleanly detaches active scene and disposes injected adapters. */
  dispose(): void;
}
```

## 3. Data Structures & State
- **Deterministic ID counter:** `nextDynamicId = 1` inside `Engine` (reset on `loadScene()`), generating `"dyn_1"`, `"dyn_2"`, … for `ctx.scenes.spawn()`.
- **Pending destroy set:** `pendingDestroys: Node[]` populated by `ctx.scenes.destroy(node)` and flushed in Phase 7.
- **8-Phase Tick Execution inside `Engine.executeTick(info: TickStepInfo)`:**
  1. `input.latch(info.tick, resolveCameraProjection())`
  2. `scriptHost.setClock(info.tick, info.dt, info.time); scriptHost.flushPendingAttach()`
  3. `timers.tick(info.tick)`
  4. `scriptHost.tickScene(currentScene, info.dt)`
  5. `physicsAdapter.step(info.dt)` *(no-op `NullPhysicsAdapter` in v0.1)*
  6. `animationSystem.step(info.dt)` *(no-op hook in v0.1, implemented in v0.5)*
  7. Flush `pendingDestroys` (`scriptHost.detachSubtree`, `physicsAdapter.unregisterEntity`, detach from parent)
  8. `snapshot = snapshotBuilder.build(currentScene, info.tick)` → store `lastSnapshot`, notify `snapshotListeners`.

## 4. Invariants
1. **Zero dependencies:** Validators use hand-written TypeScript type guards (`typeof`, `Array.isArray`, range checks) — zero `zod`, `ajv`, or external packages.
2. **Format version gate:** `formatVersion !== 1` immediately throws `SchemaValidationError("$.formatVersion", ...)`.
3. **Asset referential integrity:** `buildSceneFromDocument` checks every `EntitySprite.assetId`, `EntityTilingSprite.assetId`, and `EntityText.fontAssetId` (when set) against `manifest.assets` and throws `MissingAssetError` if absent or mismatched in asset `type`.
4. **Editor metadata preservation:** `parseSceneDocument` accepts any `"editor"` object on nodes and ignores it during runtime tree construction.
5. **Forward-compatible `SceneInstance`:** `parseSceneDocument` validates `type: "SceneInstance"` (`instanceOf`, optional `overrides`) from v0.1 onward; full recursive instantiation and override merging activates in v0.4.
6. **Isolated instances:** Multiple `Engine` instances can be constructed and stepped concurrently in Vitest with zero shared mutable module-level state.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| Malformed `.u3proj` or `.u3scene.json` field | `SchemaValidationError` | Exact JSON path (e.g. `"$.settings.tickRate"`) + expected type/range |
| `EntitySprite`/`EntityTilingSprite` `assetId` or `EntityText.fontAssetId` missing from `manifest.assets` | `MissingAssetError` | Includes `assetId` and node ID |
| `loadScene(unknownId)` | `MissingAssetError` | Includes `sceneId` |
| Circular `SceneInstance` chain (v0.4) | `CyclicSceneInstanceError` | Full ordered UUID cycle |

## 6. Example Usage

```ts
const manifest = parseProjectManifest(rawProjJson);
const level1 = parseSceneDocument(rawSceneJson);

const engine = new Engine({
  manifest,
  scenes: { [level1.id]: level1 },
  scripts: { [scriptUuid]: PlayerController },
});

const snapshots = engine.stepTicks(60);
```

## 7. Non-Goals
- Disk I/O (`fs.readFile` / Tauri FS) — callers pass parsed JSON objects so `@tripleu/runtime` stays environment-agnostic.
- Writing `.u3proj` / `.u3scene.json` or generating `assets.gen.ts` (owned by Editor / CLI tooling).

## 8. Acceptance Tests (Vitest)
Colocated in `serializers.test.ts` and `Engine.test.ts`:
- [ ] `parseProjectManifest` and `parseSceneDocument` accept valid fixtures and throw `SchemaValidationError` with exact `jsonPath` on bad `formatVersion`, missing required fields, or out-of-range values.
- [ ] `buildSceneFromDocument` throws `MissingAssetError` when an `EntitySprite` references an unknown asset UUID.
- [ ] `Engine` executes all 8 phases in exact order (verified via an ordered execution trace log).
- [ ] **v0.1 Exit Criterion 1 (Scripted movement):** A scripted entity moves at fixed `dt` in response to `InputFrame`s in headless Node.
- [ ] **v0.1 Exit Criterion 2 (Determinism replay):** Two `Engine` runs with identical `(seed, InputFrame[])` produce byte-identical `JSON.stringify(snapshots)`.
- [ ] **v0.1 Exit Criterion 3 (FPS independence):** Driving `Engine.advance()` at 30, 60, and 144 simulated FPS over 1.0s produces identical `RenderSnapshot` sequences.
- [ ] Concurrent `Engine` instances do not interfere with each other's state, IDs, or PRNGs.
