import {
  HierarchyCycleError,
  type ProjectManifest,
  type SceneDocument,
  type SerializedNode,
  type SerializedScriptBinding,
  type Transform2DData,
} from "@tripleu/runtime";
import {
  addDirtySceneId,
  type EditorCommand,
  type EditorDocumentState,
} from "./EditorDocument.js";

export function findSerializedNode(
  root: SerializedNode,
  nodeId: string,
): SerializedNode | null {
  if (root.id === nodeId) return root;
  if (!root.children) return null;
  for (const child of root.children) {
    const found = findSerializedNode(child, nodeId);
    if (found) return found;
  }
  return null;
}

function mapTree(
  node: SerializedNode,
  visitor: (n: SerializedNode) => SerializedNode,
): SerializedNode {
  const mappedChildren = node.children?.map((c) => mapTree(c, visitor));
  const next: SerializedNode = mappedChildren
    ? { ...node, children: mappedChildren }
    : node;
  return visitor(next);
}

function removeFromTree(
  node: SerializedNode,
  targetId: string,
): { readonly tree: SerializedNode; readonly removed: SerializedNode | null } {
  if (!node.children || node.children.length === 0) {
    return { tree: node, removed: null };
  }
  let removed: SerializedNode | null = null;
  const nextChildren: SerializedNode[] = [];
  for (const child of node.children) {
    if (child.id === targetId) {
      removed = child;
      continue;
    }
    const res = removeFromTree(child, targetId);
    if (res.removed) removed = res.removed;
    nextChildren.push(res.tree);
  }
  return { tree: { ...node, children: nextChildren }, removed };
}

function containsNode(node: SerializedNode, targetId: string): boolean {
  if (node.id === targetId) return true;
  if (!node.children) return false;
  return node.children.some((c) => containsNode(c, targetId));
}

function getSceneOrThrow(state: EditorDocumentState, sceneId: string): SceneDocument {
  const scene = state.scenes[sceneId];
  if (!scene) {
    throw new Error(`Scene "${sceneId}" not found in EditorDocument`);
  }
  return scene;
}

function replaceScene(
  state: EditorDocumentState,
  sceneId: string,
  nextScene: SceneDocument,
): EditorDocumentState {
  return {
    ...state,
    scenes: {
      ...state.scenes,
      [sceneId]: nextScene,
    },
    dirtySceneIds: addDirtySceneId(state.dirtySceneIds, sceneId),
  };
}

export function createAddNodeCommand(
  sceneId: string,
  parentId: string,
  node: SerializedNode,
  insertIndex?: number,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Add ${node.type} "${node.name ?? node.id}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      if (!findSerializedNode(scene.root, parentId)) {
        throw new Error(`Parent node "${parentId}" not found in scene "${sceneId}"`);
      }
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== parentId) return n;
        const children = [...(n.children ?? [])];
        const idx =
          insertIndex !== undefined
            ? Math.max(0, Math.min(insertIndex, children.length))
            : children.length;
        children.splice(idx, 0, node);
        return { ...n, children };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createDeleteNodeCommand(
  sceneId: string,
  nodeId: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Delete node "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      if (scene.root.id === nodeId) {
        throw new Error("Cannot delete the root Scene node");
      }
      const { tree, removed } = removeFromTree(scene.root, nodeId);
      if (!removed) {
        throw new Error(`Node "${nodeId}" not found in scene "${sceneId}"`);
      }
      prevScene = scene;
      return replaceScene(state, sceneId, { ...scene, root: tree });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createReparentNodeCommand(
  sceneId: string,
  nodeId: string,
  newParentId: string,
  insertIndex?: number,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Reparent node "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      if (scene.root.id === nodeId) {
        throw new Error("Cannot reparent the root Scene node");
      }
      const moving = findSerializedNode(scene.root, nodeId);
      if (!moving) {
        throw new Error(`Node "${nodeId}" not found in scene "${sceneId}"`);
      }
      if (!findSerializedNode(scene.root, newParentId)) {
        throw new Error(`Target parent "${newParentId}" not found in scene "${sceneId}"`);
      }
      if (nodeId === newParentId || containsNode(moving, newParentId)) {
        throw new HierarchyCycleError(newParentId, nodeId);
      }

      prevScene = scene;
      const { tree: withoutNode } = removeFromTree(scene.root, nodeId);
      const nextRoot = mapTree(withoutNode, (n) => {
        if (n.id !== newParentId) return n;
        const children = [...(n.children ?? [])];
        const idx =
          insertIndex !== undefined
            ? Math.max(0, Math.min(insertIndex, children.length))
            : children.length;
        children.splice(idx, 0, moving);
        return { ...n, children };
      });

      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createUpdateNodeCommand(
  sceneId: string,
  nodeId: string,
  patch: Partial<SerializedNode>,
  label?: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: label ?? `Update node "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      if (!findSerializedNode(scene.root, nodeId)) {
        throw new Error(`Node "${nodeId}" not found in scene "${sceneId}"`);
      }
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) =>
        n.id === nodeId ? { ...n, ...patch } : n,
      );
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createUpdateTransformCommand(
  sceneId: string,
  nodeId: string,
  transformPatch: Partial<Transform2DData>,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Transform "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      if (!findSerializedNode(scene.root, nodeId)) {
        throw new Error(`Node "${nodeId}" not found in scene "${sceneId}"`);
      }
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) =>
        n.id === nodeId
          ? { ...n, transform: { ...n.transform, ...transformPatch } }
          : n,
      );
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createAttachScriptCommand(
  sceneId: string,
  nodeId: string,
  binding: SerializedScriptBinding,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Attach script to "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      if (!findSerializedNode(scene.root, nodeId)) {
        throw new Error(`Node "${nodeId}" not found in scene "${sceneId}"`);
      }
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) =>
        n.id === nodeId
          ? { ...n, scripts: [...(n.scripts ?? []), binding] }
          : n,
      );
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createDetachScriptCommand(
  sceneId: string,
  nodeId: string,
  scriptIndex: number,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Detach script from "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      if (!findSerializedNode(scene.root, nodeId)) {
        throw new Error(`Node "${nodeId}" not found in scene "${sceneId}"`);
      }
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId || !n.scripts) return n;
        const nextScripts = n.scripts.filter((_, idx) => idx !== scriptIndex);
        return { ...n, scripts: nextScripts };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createUpdateManifestCommand(
  nextManifest: ProjectManifest,
  label = "Update project manifest",
): EditorCommand {
  let prevManifest: ProjectManifest | null = null;
  return {
    label,
    apply(state) {
      prevManifest = state.manifest;
      return { ...state, manifest: nextManifest, dirtyManifest: true };
    },
    revert(state) {
      if (!prevManifest) return state;
      return { ...state, manifest: prevManifest, dirtyManifest: true };
    },
  };
}

export function snapValue(value: number, gridSize: number): number {
  if (!Number.isFinite(gridSize) || gridSize <= 0) {
    throw new RangeError("Grid snap size must be positive");
  }
  return Math.round(value / gridSize) * gridSize;
}
