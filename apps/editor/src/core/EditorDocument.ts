import type { ProjectManifest, SceneDocument } from "@tripleu/runtime";

export interface EditorDocumentState {
  readonly projectDir: string;
  readonly manifestPath: string;
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  readonly activeSceneId: string;
  readonly dirtyManifest: boolean;
  readonly dirtySceneIds: readonly string[];
}

export interface EditorCommand {
  readonly label: string;
  apply(state: EditorDocumentState): EditorDocumentState;
  revert(state: EditorDocumentState): EditorDocumentState;
}

export class EditorDocument {
  private _state: EditorDocumentState;
  private readonly undoStack: EditorCommand[] = [];
  private readonly redoStack: EditorCommand[] = [];
  private readonly listeners = new Set<(state: EditorDocumentState) => void>();
  private readonly maxHistory: number;

  constructor(initial: EditorDocumentState, maxHistory = 100) {
    this._state = initial;
    this.maxHistory = Math.max(1, maxHistory);
  }

  get state(): EditorDocumentState {
    return this._state;
  }

  get isDirty(): boolean {
    return this._state.dirtyManifest || this._state.dirtySceneIds.length > 0;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  execute(command: EditorCommand): void {
    this._state = command.apply(this._state);
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.notify();
  }

  undo(): boolean {
    const cmd = this.undoStack.pop();
    if (!cmd) return false;
    this._state = cmd.revert(this._state);
    this.redoStack.push(cmd);
    this.notify();
    return true;
  }

  redo(): boolean {
    const cmd = this.redoStack.pop();
    if (!cmd) return false;
    this._state = cmd.apply(this._state);
    this.undoStack.push(cmd);
    this.notify();
    return true;
  }

  setActiveScene(sceneId: string): void {
    if (!this._state.scenes[sceneId]) {
      throw new Error(`Scene "${sceneId}" not found in EditorDocument`);
    }
    if (this._state.activeSceneId === sceneId) return;
    this._state = { ...this._state, activeSceneId: sceneId };
    this.notify();
  }

  markSaved(): void {
    if (!this.isDirty) return;
    this._state = {
      ...this._state,
      dirtyManifest: false,
      dirtySceneIds: [],
    };
    this.notify();
  }

  subscribe(listener: (state: EditorDocumentState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      listener(this._state);
    }
  }
}

export function addDirtySceneId(
  existing: readonly string[],
  sceneId: string,
): readonly string[] {
  return existing.includes(sceneId) ? existing : [...existing, sceneId];
}
