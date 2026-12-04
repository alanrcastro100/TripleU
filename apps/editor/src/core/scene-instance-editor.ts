import {
  CyclicSceneInstanceError,
  expandSceneInstance,
  findSceneInstanceCycle,
  mergeSerializedNodeOverride,
  type SceneDocument,
  type SerializedNode,
  type SerializedScriptBinding,
} from "@tripleu/runtime";
import {
  addDirtySceneId,
  type EditorCommand,
  type EditorDocumentState,
} from "./EditorDocument.js";
import { findSerializedNode } from "./scene-commands.js";

export type SceneSelection =
  | { readonly kind: "node"; readonly nodeId: string }
  | {
      readonly kind: "instanceChild";
      readonly instanceNodeId: string;
      readonly relativePath: string;
    };

export interface InstanceChildInspection {
  readonly instanceNodeId: string;
  readonly sourceSceneId: string;
  readonly sourceSceneName: string | null;
  readonly relativePath: string;
  readonly baseNode: SerializedNode | null;
  readonly effectiveNode: SerializedNode | null;
  readonly overriddenFields: ReadonlySet<string>;
  readonly staleOverridePaths: readonly string[];
  readonly missingSceneId: string | null;
  readonly cycle: readonly string[] | null;
}

export function wouldCreateSceneCycle(
  hostSceneId: string,
  sourceSceneId: string,
  scenes: Readonly<Record<string, SceneDocument>>,
): readonly string[] | null {
  return findSceneInstanceCycle(hostSceneId, sourceSceneId, (id) => scenes[id]);
}

export function listOverriddenFields(
  overridePatch: Partial<SerializedNode> | undefined,
): ReadonlySet<string> {
  const fields = new Set<string>();
  if (!overridePatch) return fields;

  for (const [key, value] of Object.entries(overridePatch)) {
    if (value === undefined) continue;
    if (key === "transform" && typeof value === "object" && value !== null) {
      for (const [tk, tv] of Object.entries(value)) {
        if (tv !== undefined) fields.add(`transform.${tk}`);
      }
    } else if (key === "style" && typeof value === "object" && value !== null) {
      for (const [sk, sv] of Object.entries(value)) {
        if (sv !== undefined) fields.add(`style.${sk}`);
      }
    } else if (key === "collider" && typeof value === "object" && value !== null) {
      for (const [ck, cv] of Object.entries(value)) {
        if (cv !== undefined) fields.add(`collider.${ck}`);
      }
    } else if (key === "scripts" && Array.isArray(value)) {
      for (const binding of value as readonly SerializedScriptBinding[]) {
        if (binding.props && Object.keys(binding.props).length > 0) {
          for (const [pk, pv] of Object.entries(binding.props)) {
            if (pv !== undefined) {
              fields.add(`scripts.${binding.scriptId}.props.${pk}`);
            }
          }
        } else {
          fields.add(`scripts.${binding.scriptId}`);
        }
      }
    } else {
      fields.add(key);
    }
  }

  return fields;
}

export function resolveInstanceInspection(
  hostScene: SceneDocument,
  instanceNodeId: string,
  relativePath: string,
  scenes: Readonly<Record<string, SceneDocument>>,
): InstanceChildInspection {
  const instanceNode = findSerializedNode(hostScene.root, instanceNodeId);
  if (!instanceNode || instanceNode.type !== "SceneInstance") {
    return {
      instanceNodeId,
      sourceSceneId: "",
      sourceSceneName: null,
      relativePath,
      baseNode: null,
      effectiveNode: null,
      overriddenFields: new Set(),
      staleOverridePaths: [],
      missingSceneId: null,
      cycle: null,
    };
  }

  const sourceSceneId = instanceNode.instanceOf ?? "";
  const sourceScene = scenes[sourceSceneId] ?? null;
  const overriddenFields = listOverriddenFields(instanceNode.overrides?.[relativePath]);

  const targetPrefixedId =
    relativePath === "root"
      ? instanceNode.id
      : `${instanceNode.id}/${relativePath.slice("root/".length)}`;

  try {
    const { overrides: _omit, ...withoutOverrides } = instanceNode;
    const baseExpanded = expandSceneInstance(withoutOverrides, {
      resolveScene: (id) => scenes[id],
      activeSceneStack: [hostScene.id],
      strictOverrides: false,
      strictMissingScene: false,
    });

    if (baseExpanded.missingSceneId !== null) {
      return {
        instanceNodeId,
        sourceSceneId,
        sourceSceneName: null,
        relativePath,
        baseNode: null,
        effectiveNode: null,
        overriddenFields,
        staleOverridePaths: [],
        missingSceneId: baseExpanded.missingSceneId,
        cycle: null,
      };
    }

    const effectiveExpanded = expandSceneInstance(instanceNode, {
      resolveScene: (id) => scenes[id],
      activeSceneStack: [hostScene.id],
      strictOverrides: false,
      strictMissingScene: false,
    });

    return {
      instanceNodeId,
      sourceSceneId,
      sourceSceneName: sourceScene?.name ?? null,
      relativePath,
      baseNode: findSerializedNode(baseExpanded.root, targetPrefixedId),
      effectiveNode: findSerializedNode(effectiveExpanded.root, targetPrefixedId),
      overriddenFields,
      staleOverridePaths: effectiveExpanded.staleOverridePaths,
      missingSceneId: null,
      cycle: null,
    };
  } catch (err) {
    if (err instanceof CyclicSceneInstanceError) {
      return {
        instanceNodeId,
        sourceSceneId,
        sourceSceneName: sourceScene?.name ?? null,
        relativePath,
        baseNode: null,
        effectiveNode: null,
        overriddenFields,
        staleOverridePaths: [],
        missingSceneId: null,
        cycle: err.cycle,
      };
    }
    throw err;
  }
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

function assertSceneInstanceNode(scene: SceneDocument, nodeId: string): SerializedNode {
  const node = findSerializedNode(scene.root, nodeId);
  if (!node) {
    throw new Error(`Node "${nodeId}" not found in scene "${scene.id}"`);
  }
  if (node.type !== "SceneInstance") {
    throw new Error(
      `Node "${nodeId}" has type "${node.type}", expected "SceneInstance"`,
    );
  }
  return node;
}

export function createAddSceneInstanceCommand(
  sceneId: string,
  parentId: string,
  instanceNode: SerializedNode,
  insertIndex?: number,
): EditorCommand {
  if (instanceNode.type !== "SceneInstance" || !instanceNode.instanceOf) {
    throw new Error('instanceNode must have type "SceneInstance" and non-empty instanceOf');
  }
  let prevScene: SceneDocument | null = null;

  return {
    label: `Instance scene "${instanceNode.name ?? instanceNode.id}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      if (!findSerializedNode(scene.root, parentId)) {
        throw new Error(`Parent node "${parentId}" not found in scene "${sceneId}"`);
      }
      const cycle = wouldCreateSceneCycle(sceneId, instanceNode.instanceOf!, state.scenes);
      if (cycle) {
        throw new CyclicSceneInstanceError(cycle);
      }
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== parentId) return n;
        const children = [...(n.children ?? [])];
        const idx =
          insertIndex !== undefined
            ? Math.max(0, Math.min(insertIndex, children.length))
            : children.length;
        children.splice(idx, 0, instanceNode);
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

function mergeOverridePatch(
  existing: Partial<SerializedNode> | undefined,
  incoming: Partial<SerializedNode>,
): Partial<SerializedNode> {
  // Reuse runtime's mergeSerializedNodeOverride on a synthetic shell and strip id/type
  const baseShell: SerializedNode = {
    id: "__override_shell__",
    type: "Entity",
    ...(existing ?? {}),
  };
  const merged = mergeSerializedNodeOverride(baseShell, incoming);
  const { id: _id, type: _type, ...cleanPatch } = merged;
  return cleanPatch;
}

export function createSetInstanceOverrideCommand(
  sceneId: string,
  instanceNodeId: string,
  relativePath: string,
  patch: Partial<SerializedNode>,
  label?: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;

  return {
    label: label ?? `Override "${relativePath}" on "${instanceNodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertSceneInstanceNode(scene, instanceNodeId);
      prevScene = scene;

      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== instanceNodeId) return n;
        const nextOverrides: Record<string, Partial<SerializedNode>> = {
          ...(n.overrides ?? {}),
          [relativePath]: mergeOverridePatch(n.overrides?.[relativePath], patch),
        };
        return { ...n, overrides: nextOverrides };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

function removeFieldFromPatch(
  patch: Partial<SerializedNode>,
  fieldPath: string,
): Partial<SerializedNode> {
  const next: Record<string, unknown> = { ...patch };

  if (fieldPath.startsWith("transform.")) {
    const subKey = fieldPath.slice("transform.".length);
    if (patch.transform) {
      const nextTf: Record<string, unknown> = { ...patch.transform };
      delete nextTf[subKey];
      if (Object.keys(nextTf).length === 0) {
        delete next.transform;
      } else {
        next.transform = nextTf;
      }
    }
  } else if (fieldPath.startsWith("style.")) {
    const subKey = fieldPath.slice("style.".length);
    if (patch.style) {
      const nextStyle: Record<string, unknown> = { ...patch.style };
      delete nextStyle[subKey];
      if (Object.keys(nextStyle).length === 0) {
        delete next.style;
      } else {
        next.style = nextStyle;
      }
    }
  } else if (fieldPath.startsWith("collider.")) {
    const subKey = fieldPath.slice("collider.".length);
    if (patch.collider) {
      const nextCol: Record<string, unknown> = { ...patch.collider };
      delete nextCol[subKey];
      if (Object.keys(nextCol).length === 0) {
        delete next.collider;
      } else {
        next.collider = nextCol;
      }
    }
  } else if (fieldPath.startsWith("scripts.")) {
    const rest = fieldPath.slice("scripts.".length);
    const propsIdx = rest.indexOf(".props.");
    if (patch.scripts) {
      const nextScripts: SerializedScriptBinding[] = [];
      for (const binding of patch.scripts) {
        if (propsIdx !== -1) {
          const scriptId = rest.slice(0, propsIdx);
          const propKey = rest.slice(propsIdx + ".props.".length);
          if (binding.scriptId === scriptId && binding.props) {
            const nextProps = { ...binding.props };
            delete nextProps[propKey];
            if (Object.keys(nextProps).length > 0) {
              nextScripts.push({ scriptId: binding.scriptId, props: nextProps });
            }
          } else {
            nextScripts.push(binding);
          }
        } else if (binding.scriptId !== rest) {
          nextScripts.push(binding);
        }
      }
      if (nextScripts.length === 0) {
        delete next.scripts;
      } else {
        next.scripts = nextScripts;
      }
    }
  } else {
    delete next[fieldPath];
  }

  return next as Partial<SerializedNode>;
}

function finalizeNodeOverrides(
  node: SerializedNode,
  overrides: Record<string, Partial<SerializedNode>>,
): SerializedNode {
  if (Object.keys(overrides).length === 0) {
    const { overrides: _removed, ...rest } = node;
    return rest;
  }
  return { ...node, overrides };
}

export function createRevertOverrideFieldCommand(
  sceneId: string,
  instanceNodeId: string,
  relativePath: string,
  fieldPath: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;

  return {
    label: `Revert "${fieldPath}" on "${relativePath}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertSceneInstanceNode(scene, instanceNodeId);
      prevScene = scene;

      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== instanceNodeId || !n.overrides) return n;
        const existingPatch = n.overrides[relativePath];
        if (!existingPatch) return n;

        const nextOverrides: Record<string, Partial<SerializedNode>> = { ...n.overrides };
        const cleanedPatch = removeFieldFromPatch(existingPatch, fieldPath);
        if (Object.keys(cleanedPatch).length === 0) {
          delete nextOverrides[relativePath];
        } else {
          nextOverrides[relativePath] = cleanedPatch;
        }
        return finalizeNodeOverrides(n, nextOverrides);
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createRevertAllOverridesCommand(
  sceneId: string,
  instanceNodeId: string,
  relativePath?: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;

  return {
    label: relativePath
      ? `Revert all overrides on "${relativePath}"`
      : `Revert all overrides on "${instanceNodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertSceneInstanceNode(scene, instanceNodeId);
      prevScene = scene;

      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== instanceNodeId || !n.overrides) return n;
        if (!relativePath) {
          return finalizeNodeOverrides(n, {});
        }
        const nextOverrides: Record<string, Partial<SerializedNode>> = { ...n.overrides };
        delete nextOverrides[relativePath];
        return finalizeNodeOverrides(n, nextOverrides);
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createPruneStaleOverridesCommand(
  sceneId: string,
  instanceNodeId: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;

  return {
    label: `Prune stale overrides on "${instanceNodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertSceneInstanceNode(scene, instanceNodeId);
      const inspection = resolveInstanceInspection(
        scene,
        instanceNodeId,
        "root",
        state.scenes,
      );
      if (inspection.staleOverridePaths.length === 0) return state;

      prevScene = scene;
      const staleSet = new Set(inspection.staleOverridePaths);
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== instanceNodeId || !n.overrides) return n;
        const nextOverrides: Record<string, Partial<SerializedNode>> = {};
        for (const [k, v] of Object.entries(n.overrides)) {
          if (!staleSet.has(k)) nextOverrides[k] = v;
        }
        return finalizeNodeOverrides(n, nextOverrides);
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      if (!prevScene) return state;
      return replaceScene(state, sceneId, prevScene);
    },
  };
}

export function createNewSceneCommand(options: {
  readonly sceneId: string;
  readonly name: string;
  readonly key: string;
  readonly relPath: string;
}): EditorCommand {
  let prevState: EditorDocumentState | null = null;

  return {
    label: `Create scene "${options.name}"`,
    apply(state) {
      if (state.scenes[options.sceneId] || state.manifest.scenes[options.sceneId]) {
        throw new Error(`Scene ID "${options.sceneId}" already exists`);
      }
      prevState = state;
      const newScene: SceneDocument = {
        formatVersion: 1,
        id: options.sceneId,
        name: options.name,
        root: {
          id: "root",
          type: "Scene",
          name: options.name,
          children: [],
        },
      };
      return {
        ...state,
        manifest: {
          ...state.manifest,
          scenes: {
            ...state.manifest.scenes,
            [options.sceneId]: { key: options.key, path: options.relPath },
          },
        },
        scenes: {
          ...state.scenes,
          [options.sceneId]: newScene,
        },
        dirtyManifest: true,
        dirtySceneIds: addDirtySceneId(state.dirtySceneIds, options.sceneId),
      };
    },
    revert(state) {
      if (!prevState) return state;
      return prevState;
    },
  };
}
