# LLD: `ScriptHost` & `ScriptContext`

- **Package:** `@tripleu/runtime`
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`02-runtime-spec.md`](../02-runtime-spec.md)
- **Related ADRs:** [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md), [`ADR-004`](../adrs/ADR-004-asset-uuids-and-generated-keys.md)

---

## 1. Purpose
`ScriptHost` manages script registration, instantiation, inspector `props` hydration, per-node `ScriptContext` creation (with per-node `mulberry32` PRNG and owner-scoped event/timer wrappers), and lifecycle hook execution (`onAttach`, `onReady`, `onTick`, `onDetach`).

## 2. Public API Signatures

```ts
// packages/runtime/src/scripting/Script.ts

export abstract class Script<TNode extends Node = Node> {
  /** Assigned by ScriptHost before onAttach. Never reassign in user code. */
  readonly node!: TNode;

  onAttach?(ctx: ScriptContext): void;
  onReady?(ctx: ScriptContext): void;
  onTick?(dt: number, ctx: ScriptContext): void;
  onDetach?(ctx: ScriptContext): void;
}

export type ScriptConstructor<TNode extends Node = Node> = new () => Script<TNode>;
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
```

```ts
// packages/runtime/src/scripting/ScriptHost.ts

export class MissingScriptError extends Error {
  readonly scriptId: string;
  constructor(scriptId: string);
}

export interface ScriptHostDeps {
  readonly projectSeed: number;
  readonly eventBus: EventBus;
  readonly timerManager: TimerManager;
  readonly inputApi: InputApi;
  readonly audioApi: AudioApi;
  readonly sceneApi: SceneApi;
  readonly physicsApi: PhysicsApi;
  readonly storageApi: StorageApi;
  readonly platformApi: PlatformApi;
  readonly logger?: (...args: unknown[]) => void;
}

export class ScriptHost {
  constructor(deps: ScriptHostDeps);

  /** Registers a compiled Script class under its manifest UUID (or test key). */
  register(scriptId: string, ctor: ScriptConstructor): void;

  /** Checks if a scriptId is registered. */
  has(scriptId: string): boolean;

  /**
   * Instantiates a script, applies serializable `props`, binds `script.node = node`,
   * attaches it to `node`, and queues it for Phase 2 (Spawn Flush).
   */
  attachScript(node: Node, scriptId: string, props?: Record<string, JsonValue>): Script;

  /** Updates tick/time/dt read by all ScriptContext views at the start of each tick. */
  setClock(tick: number, dt: number, time: number): void;

  /** Phase 2: Invokes onAttach(ctx) then onReady(ctx) for all newly queued scripts/nodes. */
  flushPendingAttach(): void;

  /** Phase 4: Invokes onTick(dt, ctx) across enabled nodes in pre-order DFS. */
  tickScene(scene: Scene, dt: number): void;

  /** Phase 7: Invokes onDetach(ctx) (children before parent) and cleans up owned events/timers. */
  detachSubtree(root: Node): void;

  /** Resets per-node contexts and pending queues (used on scene reload/reset). */
  clear(): void;
}
```

## 3. Data Structures & State
- `registry: Map<string, ScriptConstructor>` — maps `scriptId` → class constructor.
- `nodeContexts: Map<string, ScriptContext>` — one memoized `ScriptContext` per `node.id` so every script on the same node shares the node's deterministic `ctx.rng` stream and `ownerId`.
- `pendingAttach: Array<{ node: Node; script: Script }>` — FIFO queue flushed in Phase 2.
- `clockState: { tick: number; dt: number; time: number }` — shared read-only view exposed via getters on `ScriptContext`.
- **Owner-scoped API wrappers:**
  - `ctx.events` wraps `EventBus` so `ctx.events.on(ev, fn)` and `ctx.events.once(ev, fn)` automatically pass `ownerId = node.id`.
  - `ctx.timers` wraps `TimerManager` so `afterTicks` / `everyTicks` automatically pass `ownerId = node.id`.

## 4. Invariants
1. **Per-node PRNG seeding:** `ctx.rng` is created once per `node.id` via `createPrng(hash32(projectSeed, node.id))` and persisted for the node's lifetime.
2. **Lifecycle ordering:** Every script strictly observes `onAttach` → `onReady` → `onTick` (0..N times) → `onDetach`. No script receives `onTick` before `onReady`, and no script receives `onTick` after `node.pendingDestroy === true`.
3. **Props hydration:** Only own enumerable properties present on the instantiated script (or plain data keys, never `"node"`, `"__proto__"`, `"constructor"`, `"prototype"`) are hydrated from serialized `props`, before `onAttach`.
4. **Automatic leak prevention:** `detachSubtree(root)` invokes `onDetach` bottom-up (children before parent, scripts in reverse attachment order) and then calls `eventBus.removeByOwner(node.id)` and `timerManager.cancelByOwner(node.id)` for every detached node.
5. **No dynamic `eval` or `Function`:** `ScriptHost` executes only registered ES module constructors (compiled ahead of time by Vite/`esbuild` or imported directly in Vitest).

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `attachScript` with unregistered `scriptId` | `MissingScriptError` | Includes `scriptId` |
| `props` attempts to overwrite reserved key (`"node"`, `"__proto__"`, `"constructor"`, `"prototype"`) | `Error` | `"Forbidden script prop key: <key>"` |
| User script throws inside `onAttach`/`onReady`/`onTick`/`onDetach` | Propagates (re-thrown) | Runtime never silently swallows script exceptions; Editor Play Mode catches at host boundary and halts simulation with diagnostics |

## 6. Example Usage

```ts
host.register("scripts.player", PlayerController);
host.attachScript(playerSprite, "scripts.player", { speed: 180 });
host.flushPendingAttach(); // calls onAttach then onReady
host.setClock(0, 1 / 60, 0);
host.tickScene(scene, 1 / 60); // calls onTick(1/60, ctx)
```

## 7. Non-Goals
- Transpiling TypeScript at runtime (handled by Editor `esbuild` watcher or bundler before registration).
- Stateful in-place script hot-reload (explicitly deferred per [`ADR-002`](../adrs/ADR-002-fixed-step-determinism.md)).
- VM/Web Worker isolation (static lint + no-DOM `tsconfig` enforces purity).

## 8. Acceptance Tests (Vitest)
Colocated in `ScriptHost.test.ts`:
- [ ] Registers and attaches multiple scripts to one `Node`; executes `onAttach` → `onReady` → `onTick` in exact attachment order.
- [ ] Hydrates serialized `props` before `onAttach` and rejects forbidden keys (`"node"`, `"__proto__"`).
- [ ] Throws `MissingScriptError` for unregistered `scriptId`.
- [ ] `ctx.rng()` is deterministic per `(projectSeed, node.id)` and advances across repeated calls within the same tick.
- [ ] `detachSubtree` calls `onDetach` children-before-parent and automatically purges `ctx.events` listeners and `ctx.timers` registered by detached nodes.
- [ ] Disabled nodes (`enabled = false`) and `pendingDestroy` nodes are skipped during `tickScene`.
