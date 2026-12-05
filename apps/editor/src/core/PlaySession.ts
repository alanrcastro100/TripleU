import {
  Engine,
  NullPhysicsAdapter,
  SimplePhysicsAdapter,
  parseProjectManifest,
  parseSceneDocument,
  type AudioBackend,
  type PhysicsAdapter,
  type ProjectManifest,
  type RenderSnapshot,
  type SceneDocument,
  type ScriptConstructor,
} from "@tripleu/runtime";

export interface PlayConsoleEntry {
  readonly tick: number;
  readonly level: "log" | "error";
  readonly message: string;
}

export interface PlaySessionOptions {
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  readonly entrySceneId: string;
  readonly scripts: Readonly<Record<string, ScriptConstructor>>;
  readonly audioBackend?: AudioBackend;
  readonly physicsAdapter?: PhysicsAdapter;
  readonly onSnapshot?: (
    prev: RenderSnapshot | null,
    curr: RenderSnapshot,
    alpha: number,
  ) => void;
  readonly onConsole?: (entry: PlayConsoleEntry) => void;
  readonly onError?: (err: Error) => void;
}

export class PlaySession {
  readonly engine: Engine;

  private _paused = false;
  private _running = true;
  private _scriptsStale = false;
  private prevSnap: RenderSnapshot | null = null;
  private currSnap: RenderSnapshot | null = null;
  private readonly unsubSnapshot: () => void;
  private readonly onSnapshotCb: PlaySessionOptions["onSnapshot"];
  private readonly onConsoleCb: PlaySessionOptions["onConsole"];
  private readonly onErrorCb: PlaySessionOptions["onError"];

  constructor(options: PlaySessionOptions) {
    this.onSnapshotCb = options.onSnapshot;
    this.onConsoleCb = options.onConsole;
    this.onErrorCb = options.onError;

    // Deep-clone and validate in-memory contracts so EditorDocument is never mutated
    const clonedManifest = parseProjectManifest({
      ...structuredClone(options.manifest),
      entrySceneId: options.entrySceneId,
    });
    const clonedScenes: Record<string, SceneDocument> = {};
    for (const [id, doc] of Object.entries(options.scenes)) {
      clonedScenes[id] = parseSceneDocument(structuredClone(doc));
    }

    this.engine = new Engine({
      manifest: clonedManifest,
      scenes: clonedScenes,
      scripts: options.scripts,
      ...(options.audioBackend ? { audioBackend: options.audioBackend } : {}),
      ...(options.physicsAdapter ? { physicsAdapter: options.physicsAdapter } : {}),
      logger: (...args: unknown[]) => {
        const message = args
          .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
          .join(" ");
        this.onConsoleCb?.({
          tick: this.engine.clock.currentTick,
          level: "log",
          message,
        });
      },
    });

    this.unsubSnapshot = this.engine.onSnapshot((snap) => {
      this.prevSnap = this.currSnap;
      this.currSnap = snap;
    });
  }

  get paused(): boolean {
    return this._paused;
  }

  get running(): boolean {
    return this._running;
  }

  get scriptsStale(): boolean {
    return this._scriptsStale;
  }

  markScriptsStale(): void {
    this._scriptsStale = true;
  }

  pause(): void {
    this._paused = true;
  }

  resume(): void {
    if (!this._running) return;
    this._paused = false;
  }

  advanceFrame(dtSec: number): void {
    if (!this._running || this._paused) return;
    try {
      this.engine.advance(dtSec);
      if (this.currSnap) {
        this.onSnapshotCb?.(this.prevSnap, this.currSnap, this.engine.clock.alpha);
      }
    } catch (err) {
      this.handleRuntimeError(err);
    }
  }

  stepSingleTick(): RenderSnapshot | null {
    if (!this._running) return null;
    try {
      const snaps = this.engine.stepTicks(1);
      const snap = snaps[0] ?? this.currSnap;
      if (snap) {
        this.onSnapshotCb?.(this.prevSnap, snap, 1);
      }
      return snap ?? null;
    } catch (err) {
      this.handleRuntimeError(err);
      return null;
    }
  }

  dispose(): void {
    if (!this._running) return;
    this._running = false;
    this._paused = true;
    this.unsubSnapshot();
    this.engine.dispose();
  }

  private handleRuntimeError(err: unknown): void {
    this._paused = true;
    const error = err instanceof Error ? err : new Error(String(err));
    this.onConsoleCb?.({
      tick: this.engine.clock.currentTick,
      level: "error",
      message: error.message,
    });
    this.onErrorCb?.(error);
  }
}

export async function resolvePlayPhysicsAdapter(
  manifest: ProjectManifest,
): Promise<PhysicsAdapter> {
  const kind = manifest.settings.physics.adapter;
  if (kind === "rapier") {
    const { RapierPhysicsAdapter } = await import("@tripleu/physics-rapier");
    return RapierPhysicsAdapter.create();
  }
  if (kind === "simple") {
    return new SimplePhysicsAdapter();
  }
  return new NullPhysicsAdapter();
}
