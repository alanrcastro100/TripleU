import {
  ApartmentOutlined,
  AppstoreOutlined,
  BorderOutlined,
  DeleteOutlined,
  DeploymentUnitOutlined,
  FontSizeOutlined,
  PictureOutlined,
  PlusOutlined,
  SettingOutlined,
  SoundOutlined,
  TableOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import {
  CyclicSceneInstanceError,
  expandSceneInstance,
  type SceneDocument,
  type SerializedNode,
  type SerializedNodeType,
} from "@tripleu/runtime";
import { Button, Dropdown, Space, Tag, Tree, Typography } from "antd";
import type { DataNode, TreeProps } from "antd/es/tree";
import type { ReactNode } from "react";
import type { SceneSelection } from "../core/scene-instance-editor.js";
import type { EditorI18n } from "../i18n/i18n.js";
import { SCENE_DRAG_MIME } from "./FileManagerPanel.js";

const { Text } = Typography;

export interface HierarchyPanelProps {
  readonly i18n: EditorI18n;
  readonly scene: SceneDocument;
  readonly scenes?: Readonly<Record<string, SceneDocument>>;
  readonly selection: SceneSelection | null;
  readonly missingAssetNodeIds: readonly string[];
  readonly missingSceneInstanceNodeIds?: readonly string[];
  readonly cyclicSceneInstanceNodeIds?: readonly string[];
  readonly onSelect: (selection: SceneSelection | null) => void;
  readonly onAddNode: (parentId: string, type: SerializedNodeType) => void;
  readonly onDeleteNode: (nodeId: string) => void;
  readonly onReparentNode: (nodeId: string, newParentId: string, insertIndex?: number) => void;
  readonly onDropScene?: (sourceSceneId: string, parentId: string) => void;
}

const CREATABLE_TYPES: readonly SerializedNodeType[] = [
  "Entity",
  "EntitySprite",
  "EntityTilingSprite",
  "EntityText",
  "Camera",
  "CoreSys",
  "CoreSysGrid",
  "CoreSysGridSeq",
  "SoundBasic",
  "SoundComplex",
];

const VIRTUAL_KEY_PREFIX = "inst::";

function encodeVirtualKey(instanceNodeId: string, relativePath: string): string {
  return `${VIRTUAL_KEY_PREFIX}${instanceNodeId}::${relativePath}`;
}

function decodeTreeKey(key: string): SceneSelection {
  if (key.startsWith(VIRTUAL_KEY_PREFIX)) {
    const rest = key.slice(VIRTUAL_KEY_PREFIX.length);
    const sep = rest.indexOf("::");
    if (sep !== -1) {
      return {
        kind: "instanceChild",
        instanceNodeId: rest.slice(0, sep),
        relativePath: rest.slice(sep + 2),
      };
    }
  }
  return { kind: "node", nodeId: key };
}

function encodeSelectionKey(selection: SceneSelection | null): string | null {
  if (!selection) return null;
  return selection.kind === "node"
    ? selection.nodeId
    : encodeVirtualKey(selection.instanceNodeId, selection.relativePath);
}

function iconForNodeType(type: SerializedNodeType): ReactNode {
  switch (type) {
    case "Scene":
      return <ApartmentOutlined />;
    case "SceneInstance":
      return <DeploymentUnitOutlined />;
    case "EntitySprite":
      return <PictureOutlined />;
    case "EntityTilingSprite":
      return <AppstoreOutlined />;
    case "EntityText":
      return <FontSizeOutlined />;
    case "Camera":
      return <VideoCameraOutlined />;
    case "CoreSys":
      return <SettingOutlined />;
    case "CoreSysGrid":
    case "CoreSysGridSeq":
      return <TableOutlined />;
    case "SoundBasic":
    case "SoundComplex":
      return <SoundOutlined />;
    default:
      return <BorderOutlined />;
  }
}

function toVirtualChildTreeData(
  instanceNode: SerializedNode,
  expandedChild: SerializedNode,
  missingSet: ReadonlySet<string>,
): DataNode {
  const prefix = `${instanceNode.id}/`;
  const relativePath = expandedChild.id.startsWith(prefix)
    ? `root/${expandedChild.id.slice(prefix.length)}`
    : "root";
  const hasOverride =
    instanceNode.overrides !== undefined &&
    instanceNode.overrides[relativePath] !== undefined &&
    Object.keys(instanceNode.overrides[relativePath]!).length > 0;

  return {
    key: encodeVirtualKey(instanceNode.id, relativePath),
    title: (
      <Space size={6} style={{ whiteSpace: "nowrap", opacity: 0.85 }}>
        {iconForNodeType(expandedChild.type)}
        <Text italic>{expandedChild.name ?? expandedChild.id}</Text>
        {hasOverride ? (
          <Tag color="gold" style={{ fontSize: 10, lineHeight: "16px", margin: 0 }}>
            ●
          </Tag>
        ) : null}
        {missingSet.has(expandedChild.id) ? (
          <Tag color="error" style={{ fontSize: 11, lineHeight: "18px", margin: 0 }}>
            !
          </Tag>
        ) : null}
      </Space>
    ),
    children: expandedChild.children?.map((c) =>
      toVirtualChildTreeData(instanceNode, c, missingSet),
    ),
  };
}

function toTreeData(
  node: SerializedNode,
  hostSceneId: string,
  scenes: Readonly<Record<string, SceneDocument>> | undefined,
  missingSet: ReadonlySet<string>,
  missingInstSet: ReadonlySet<string>,
  cyclicInstSet: ReadonlySet<string>,
): DataNode {
  const isInstance = node.type === "SceneInstance";
  let virtualChildren: DataNode[] | undefined;

  if (isInstance && scenes) {
    try {
      const expanded = expandSceneInstance(node, {
        resolveScene: (id) => scenes[id],
        activeSceneStack: [hostSceneId],
        strictOverrides: false,
        strictMissingScene: false,
      });
      if (expanded.missingSceneId === null && expanded.root.children) {
        virtualChildren = expanded.root.children.map((c) =>
          toVirtualChildTreeData(node, c, missingSet),
        );
      }
    } catch (err) {
      if (!(err instanceof CyclicSceneInstanceError)) {
        throw err;
      }
    }
  }

  const overrideCount = node.overrides ? Object.keys(node.overrides).length : 0;
  const sourceName =
    isInstance && node.instanceOf && scenes?.[node.instanceOf]
      ? scenes[node.instanceOf]!.name
      : null;

  return {
    key: node.id,
    title: (
      <Space size={6} style={{ whiteSpace: "nowrap" }}>
        {iconForNodeType(node.type)}
        <Text>{node.name ?? node.id}</Text>
        {sourceName ? (
          <Tag color="purple" style={{ fontSize: 11, lineHeight: "18px", margin: 0 }}>
            → {sourceName}
          </Tag>
        ) : null}
        {isInstance && overrideCount > 0 ? (
          <Tag color="gold" style={{ fontSize: 10, lineHeight: "16px", margin: 0 }}>
            {overrideCount}
          </Tag>
        ) : null}
        {missingSet.has(node.id) ||
        missingInstSet.has(node.id) ||
        cyclicInstSet.has(node.id) ? (
          <Tag color="error" style={{ fontSize: 11, lineHeight: "18px", margin: 0 }}>
            !
          </Tag>
        ) : null}
      </Space>
    ),
    children: isInstance
      ? virtualChildren
      : node.children?.map((c) =>
          toTreeData(c, hostSceneId, scenes, missingSet, missingInstSet, cyclicInstSet),
        ),
  };
}

export function HierarchyPanel({
  i18n,
  scene,
  scenes,
  selection,
  missingAssetNodeIds,
  missingSceneInstanceNodeIds = [],
  cyclicSceneInstanceNodeIds = [],
  onSelect,
  onAddNode,
  onDeleteNode,
  onReparentNode,
  onDropScene,
}: HierarchyPanelProps) {
  const missingSet = new Set(missingAssetNodeIds);
  const missingInstSet = new Set(missingSceneInstanceNodeIds);
  const cyclicInstSet = new Set(cyclicSceneInstanceNodeIds);

  const treeData = [
    toTreeData(scene.root, scene.id, scenes, missingSet, missingInstSet, cyclicInstSet),
  ];

  const selectedLocalNodeId = selection?.kind === "node" ? selection.nodeId : null;
  const parentId = selectedLocalNodeId ?? scene.root.id;
  const selectedKey = encodeSelectionKey(selection);

  const handleDrop: TreeProps["onDrop"] = (info) => {
    const dragKey = String(info.dragNode.key);
    const targetKey = String(info.node.key);
    if (dragKey.startsWith(VIRTUAL_KEY_PREFIX) || targetKey.startsWith(VIRTUAL_KEY_PREFIX)) {
      return;
    }
    if (dragKey === scene.root.id || dragKey === targetKey) return;
    onReparentNode(dragKey, targetKey);
  };

  const handleExternalDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const rawScene = e.dataTransfer.getData(SCENE_DRAG_MIME);
    if (!rawScene || !onDropScene) return;
    e.preventDefault();
    try {
      const parsed = JSON.parse(rawScene) as { sceneId?: string };
      if (parsed.sceneId) {
        onDropScene(parsed.sceneId, parentId);
      }
    } catch {
      // Ignore malformed drop payload
    }
  };

  return (
    <div
      style={{ padding: 12, height: "100%", display: "flex", flexDirection: "column" }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(SCENE_DRAG_MIME)) {
          e.preventDefault();
        }
      }}
      onDrop={handleExternalDrop}
    >
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 10 }}>
        <Text strong>{i18n.t("scene.hierarchy")}</Text>
        <Space size={6}>
          <Dropdown
            menu={{
              items: CREATABLE_TYPES.map((type) => ({
                key: type,
                icon: iconForNodeType(type),
                label: type,
                onClick: () => onAddNode(parentId, type),
              })),
            }}
          >
            <Button type="primary" icon={<PlusOutlined />}>
              {i18n.t("scene.addNode")}
            </Button>
          </Dropdown>
          <Button
            danger
            icon={<DeleteOutlined />}
            disabled={!selectedLocalNodeId || selectedLocalNodeId === scene.root.id}
            onClick={() => {
              if (selectedLocalNodeId) onDeleteNode(selectedLocalNodeId);
            }}
          />
        </Space>
      </Space>

      <div style={{ overflowX: "auto", overflowY: "auto", flex: 1 }}>
        <div style={{ width: "max-content", minWidth: "100%" }}>
          <Tree
            blockNode
            draggable
            defaultExpandAll
            selectedKeys={selectedKey ? [selectedKey] : []}
            treeData={treeData}
            onSelect={(keys) => onSelect(keys[0] ? decodeTreeKey(String(keys[0])) : null)}
            onDrop={handleDrop}
          />
        </div>
      </div>
    </div>
  );
}
