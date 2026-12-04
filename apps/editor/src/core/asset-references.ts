import type { SceneDocument, SerializedNode } from "@tripleu/runtime";

export interface AssetReference {
  readonly sceneId: string;
  readonly sceneName: string;
  readonly nodeId: string;
  readonly nodeName: string;
  readonly field: "assetId" | "fontAssetId" | "scriptId" | "instanceOf";
}

function scanNode(
  uuid: string,
  sceneId: string,
  sceneName: string,
  node: SerializedNode,
  out: AssetReference[],
): void {
  const nodeName = node.name ?? node.id;

  if (node.assetId === uuid) {
    out.push({ sceneId, sceneName, nodeId: node.id, nodeName, field: "assetId" });
  }
  if (node.fontAssetId === uuid) {
    out.push({ sceneId, sceneName, nodeId: node.id, nodeName, field: "fontAssetId" });
  }
  if (node.instanceOf === uuid) {
    out.push({ sceneId, sceneName, nodeId: node.id, nodeName, field: "instanceOf" });
  }
  if (node.scripts) {
    for (const binding of node.scripts) {
      if (binding.scriptId === uuid) {
        out.push({ sceneId, sceneName, nodeId: node.id, nodeName, field: "scriptId" });
      }
    }
  }
  if (node.children) {
    for (const child of node.children) {
      scanNode(uuid, sceneId, sceneName, child, out);
    }
  }
}

export function findAssetReferences(
  uuid: string,
  scenes: Readonly<Record<string, SceneDocument>>,
): readonly AssetReference[] {
  const refs: AssetReference[] = [];
  for (const scene of Object.values(scenes)) {
    scanNode(uuid, scene.id, scene.name, scene.root, refs);
  }
  refs.sort((a, b) => {
    if (a.sceneId !== b.sceneId) return a.sceneId < b.sceneId ? -1 : 1;
    if (a.nodeId !== b.nodeId) return a.nodeId < b.nodeId ? -1 : 1;
    return a.field < b.field ? -1 : a.field > b.field ? 1 : 0;
  });
  return refs;
}
