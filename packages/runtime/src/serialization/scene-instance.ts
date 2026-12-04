import type { ColliderConfig } from "../scene/Entity.js";
import type { TextStyleConfig } from "../scene/EntityText.js";
import type { Transform2DData } from "../scene/Transform2D.js";
import {
  CyclicSceneInstanceError,
  InvalidOverridePathError,
  MissingAssetError,
} from "./errors.js";
import type {
  SceneDocument,
  SerializedNode,
  SerializedScriptBinding,
} from "./serializers.js";

export type SceneResolver = (sceneId: string) => SceneDocument | undefined;

export interface ExpandSceneInstanceOptions {
  readonly resolveScene: SceneResolver;
  readonly activeSceneStack?: readonly string[];
  readonly strictOverrides?: boolean;
  readonly strictMissingScene?: boolean;
}

export interface ExpandedSceneInstanceResult {
  readonly root: SerializedNode;
  readonly staleOverridePaths: readonly string[];
  readonly missingSceneId: string | null;
}

const STRUCTURAL_KEYS = new Set<string>([
  "id",
  "type",
  "children",
  "instanceOf",
  "overrides",
]);

function mergeScripts(
  baseScripts: readonly SerializedScriptBinding[] | undefined,
  patchScripts: readonly SerializedScriptBinding[],
): readonly SerializedScriptBinding[] {
  const result: SerializedScriptBinding[] = baseScripts
    ? baseScripts.map((b) => ({
        scriptId: b.scriptId,
        ...(b.props !== undefined ? { props: { ...b.props } } : {}),
      }))
    : [];

  for (const patchBinding of patchScripts) {
    const existingIdx = result.findIndex((b) => b.scriptId === patchBinding.scriptId);
    if (existingIdx >= 0) {
      const existing = result[existingIdx]!;
      const mergedProps =
        existing.props !== undefined || patchBinding.props !== undefined
          ? { ...(existing.props ?? {}), ...(patchBinding.props ?? {}) }
          : undefined;
      result[existingIdx] = {
        scriptId: existing.scriptId,
        ...(mergedProps !== undefined ? { props: mergedProps } : {}),
      };
    } else {
      result.push({
        scriptId: patchBinding.scriptId,
        ...(patchBinding.props !== undefined ? { props: { ...patchBinding.props } } : {}),
      });
    }
  }

  return result;
}

export function mergeSerializedNodeOverride(
  base: SerializedNode,
  overridePatch: Partial<SerializedNode>,
): SerializedNode {
  const next: Record<string, unknown> = { ...base };

  for (const [key, value] of Object.entries(overridePatch)) {
    if (STRUCTURAL_KEYS.has(key) || value === undefined) {
      continue;
    }

    if (key === "transform") {
      const mergedTransform: Partial<Transform2DData> = {
        ...(base.transform ?? {}),
        ...(value as Partial<Transform2DData>),
      };
      next.transform = mergedTransform;
    } else if (key === "style") {
      const mergedStyle: TextStyleConfig = {
        ...(base.style ?? { fontSize: 16, fill: 0xffffff }),
        ...(value as Partial<TextStyleConfig>),
      };
      next.style = mergedStyle;
    } else if (key === "collider") {
      const mergedCollider: ColliderConfig = {
        ...(base.collider ?? {
          shape: "box",
          isTrigger: false,
          layer: 1,
          mask: 1,
        }),
        ...(value as Partial<ColliderConfig>),
      };
      next.collider = mergedCollider;
    } else if (key === "scripts") {
      next.scripts = mergeScripts(
        base.scripts,
        value as readonly SerializedScriptBinding[],
      );
    } else {
      next[key] = value;
    }
  }

  return next as unknown as SerializedNode;
}

interface InternalTreeNode {
  node: SerializedNode;
  relPath: string;
  children: InternalTreeNode[];
}

function rerootRelPath(relPath: string, prefixPath: string): string {
  if (relPath === "root") return prefixPath;
  if (relPath.startsWith("root/")) {
    return `${prefixPath}/${relPath.slice("root/".length)}`;
  }
  return `${prefixPath}/${relPath}`;
}

function rerootTree(tree: InternalTreeNode, prefixPath: string): InternalTreeNode {
  return {
    node: tree.node,
    relPath: rerootRelPath(tree.relPath, prefixPath),
    children: tree.children.map((c) => rerootTree(c, prefixPath)),
  };
}

function expandSceneInstanceInternal(
  instanceNode: SerializedNode,
  options: ExpandSceneInstanceOptions,
): {
  readonly tree: InternalTreeNode;
  readonly staleOverridePaths: string[];
  readonly missingSceneId: string | null;
} {
  const sourceId = instanceNode.instanceOf ?? "";
  const strictOverrides = options.strictOverrides ?? true;
  const strictMissingScene = options.strictMissingScene ?? true;
  const activeStack = options.activeSceneStack ? [...options.activeSceneStack] : [];

  const cycleStartIdx = activeStack.indexOf(sourceId);
  if (cycleStartIdx !== -1) {
    throw new CyclicSceneInstanceError([...activeStack.slice(cycleStartIdx), sourceId]);
  }

  const sourceDoc = options.resolveScene(sourceId);
  if (!sourceDoc) {
    if (strictMissingScene) {
      throw new MissingAssetError(
        sourceId,
        `SceneInstance "${instanceNode.id}" references unknown scene`,
      );
    }
    const placeholder: SerializedNode = {
      id: instanceNode.id,
      type: "Entity",
      ...(instanceNode.name !== undefined ? { name: instanceNode.name } : {}),
      ...(instanceNode.enabled !== undefined ? { enabled: instanceNode.enabled } : {}),
    };
    return {
      tree: { node: placeholder, relPath: "root", children: [] },
      staleOverridePaths: [],
      missingSceneId: sourceId,
    };
  }

  const nextStack = [...activeStack, sourceId];
  const staleOverridePaths: string[] = [];

  const buildInternalTree = (
    node: SerializedNode,
    relPath: string,
  ): InternalTreeNode => {
    if (node.type === "SceneInstance") {
      const nested = expandSceneInstanceInternal(node, {
        ...options,
        activeSceneStack: nextStack,
      });
      return rerootTree(nested.tree, relPath);
    }

    const children = (node.children ?? []).map((child) =>
      buildInternalTree(child, `${relPath}/${child.id}`),
    );
    return {
      node: { ...node },
      relPath,
      children,
    };
  };

  const rootTree = buildInternalTree(sourceDoc.root, "root");

  // Normalize instanced root from Scene -> Entity and apply instance-level name/enabled defaults
  const baseRoot: SerializedNode = {
    ...rootTree.node,
    type: "Entity",
    ...(instanceNode.name !== undefined ? { name: instanceNode.name } : {}),
    ...(instanceNode.enabled !== undefined ? { enabled: instanceNode.enabled } : {}),
  };
  rootTree.node = baseRoot;

  // Apply overrides by relative path
  const overrides = instanceNode.overrides;
  if (overrides) {
    const matchedKeys = new Set<string>();
    const applyOverrides = (entry: InternalTreeNode): void => {
      const patch = overrides[entry.relPath];
      if (patch) {
        matchedKeys.add(entry.relPath);
        entry.node = mergeSerializedNodeOverride(entry.node, patch);
      }
      for (const child of entry.children) {
        applyOverrides(child);
      }
    };
    applyOverrides(rootTree);

    for (const key of Object.keys(overrides)) {
      if (!matchedKeys.has(key)) {
        if (strictOverrides) {
          throw new InvalidOverridePathError(instanceNode.id, sourceId, key);
        }
        staleOverridePaths.push(key);
      }
    }
  }

  return {
    tree: rootTree,
    staleOverridePaths,
    missingSceneId: null,
  };
}

function materializeWithPrefixedIds(
  entry: InternalTreeNode,
  instanceId: string,
): SerializedNode {
  const prefixedId =
    entry.relPath === "root"
      ? instanceId
      : `${instanceId}/${entry.relPath.slice("root/".length)}`;

  const children =
    entry.children.length > 0
      ? entry.children.map((c) => materializeWithPrefixedIds(c, instanceId))
      : undefined;

  const { children: _ignoredChildren, ...rest } = entry.node;
  return {
    ...rest,
    id: prefixedId,
    ...(children ? { children } : {}),
  };
}

export function expandSceneInstance(
  instanceNode: SerializedNode,
  options: ExpandSceneInstanceOptions,
): ExpandedSceneInstanceResult {
  const { tree, staleOverridePaths, missingSceneId } = expandSceneInstanceInternal(
    instanceNode,
    options,
  );
  return {
    root: materializeWithPrefixedIds(tree, instanceNode.id),
    staleOverridePaths,
    missingSceneId,
  };
}

function collectInstanceTargets(node: SerializedNode, out: string[]): void {
  if (node.type === "SceneInstance" && node.instanceOf) {
    out.push(node.instanceOf);
  }
  if (node.children) {
    for (const child of node.children) {
      collectInstanceTargets(child, out);
    }
  }
}

export function findSceneInstanceCycle(
  hostSceneId: string,
  targetSceneId: string,
  resolveScene: SceneResolver,
): readonly string[] | null {
  if (hostSceneId === targetSceneId) {
    return [hostSceneId, targetSceneId];
  }

  const stack: string[] = [hostSceneId, targetSceneId];

  const dfs = (currentSceneId: string): readonly string[] | null => {
    const doc = resolveScene(currentSceneId);
    if (!doc) return null;

    const refs: string[] = [];
    collectInstanceTargets(doc.root, refs);

    for (const refId of refs) {
      const cycleStart = stack.indexOf(refId);
      if (cycleStart !== -1) {
        return [...stack.slice(cycleStart), refId];
      }
      stack.push(refId);
      const found = dfs(refId);
      stack.pop();
      if (found) return found;
    }

    return null;
  };

  return dfs(targetSceneId);
}
