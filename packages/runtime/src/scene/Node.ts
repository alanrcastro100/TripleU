import type { Script } from "../scripting/Script.js";

export type RenderSpace = "world" | "screen";

export class HierarchyCycleError extends Error {
  readonly parentId: string;
  readonly childId: string;

  constructor(parentId: string, childId: string) {
    super(`Cannot add node "${childId}" as child of "${parentId}": would create a hierarchy cycle`);
    this.name = "HierarchyCycleError";
    this.parentId = parentId;
    this.childId = childId;
  }
}

export class Node {
  readonly id: string;
  name: string;
  enabled = true;

  private _parent: Node | null = null;
  private readonly _children: Node[] = [];
  private readonly _scripts: Script<Node>[] = [];
  private _pendingDestroy = false;

  constructor(id: string, name?: string) {
    this.id = id;
    this.name = name ?? id;
  }

  get parent(): Node | null {
    return this._parent;
  }

  get children(): readonly Node[] {
    return this._children;
  }

  get scripts(): readonly Script<Node>[] {
    return this._scripts;
  }

  get pendingDestroy(): boolean {
    return this._pendingDestroy;
  }

  /** @internal */
  _markPendingDestroy(): void {
    this._pendingDestroy = true;
    for (const child of this._children) {
      child._markPendingDestroy();
    }
  }

  addChild(child: Node): void {
    if (child === this) {
      throw new HierarchyCycleError(this.id, child.id);
    }
    // Check if `child` is an ancestor of `this`
    let cur: Node | null = this._parent;
    while (cur !== null) {
      if (cur === child) {
        throw new HierarchyCycleError(this.id, child.id);
      }
      cur = cur._parent;
    }

    if (child._parent !== null) {
      child._parent.removeChild(child);
    }

    child._parent = this;
    this._children.push(child);
    child.onParentChanged();
  }

  removeChild(child: Node): boolean {
    const idx = this._children.indexOf(child);
    if (idx === -1) return false;
    this._children.splice(idx, 1);
    child._parent = null;
    child.onParentChanged();
    return true;
  }

  addScript(script: Script<Node>): void {
    if (!this._scripts.includes(script)) {
      this._scripts.push(script);
    }
  }

  removeScript(script: Script<Node>): boolean {
    const idx = this._scripts.indexOf(script);
    if (idx === -1) return false;
    this._scripts.splice(idx, 1);
    return true;
  }

  findById(id: string): Node | null {
    if (this.id === id) return this;
    for (const child of this._children) {
      const found = child.findById(id);
      if (found !== null) return found;
    }
    return null;
  }

  findByName(name: string): Node | null {
    if (this.name === name) return this;
    for (const child of this._children) {
      const found = child.findByName(name);
      if (found !== null) return found;
    }
    return null;
  }

  traversePreOrder(visitor: (node: Node) => void, includeDisabled = false): void {
    if (!includeDisabled && (!this.enabled || this._pendingDestroy)) {
      return;
    }
    visitor(this);
    for (const child of this._children) {
      child.traversePreOrder(visitor, includeDisabled);
    }
  }

  protected onParentChanged(): void {
    // Subclasses (Entity) override to invalidate cached world transforms.
  }
}
