import {
  CyclicSceneInstanceError,
  expandSceneInstance,
  type SceneDocument,
  type SerializedNode,
  type SerializedNodeType,
} from "@tripleu/runtime";
import { Button, Dropdown, Modal, Space, Tag, Tree, Typography } from "antd";
import type { MenuProps } from "antd";
import type { DataNode, TreeProps } from "antd/es/tree";
import { useState, type ReactNode } from "react";
import type { SceneSelection } from "../core/scene-instance-editor.js";
import type { EditorI18n } from "../i18n/i18n.js";
import { EditorIcon, type EditorIconName } from "./EditorIcon.js";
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
  readonly confirmBeforeDelete?: boolean;
  readonly onSelect: (selection: SceneSelection | null) => void;
  readonly onAddNode: (parentId: string, type: SerializedNodeType) => void;
  readonly onDeleteNode: (nodeId: string) => void;
  readonly onReparentNode: (nodeId: string, newParentId: string, insertIndex?: number) => void;
  readonly onDropScene?: (sourceSceneId: string, parentId: string) => void;
  readonly onOpenObjectEditor?: (nodeId: string) => void;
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

function iconNameForNodeType(type: SerializedNodeType): EditorIconName {
  switch (type) {
    case "Scene":
      return "scene";
    case "SceneInstance":
      return "sceneInstance";
    case "EntitySprite":
      return "sprite";
    case "EntityTilingSprite":
      return "tilingSprite";
    case "EntityText":
      return "text";
    case "Camera":
      return "camera";
    case "CoreSys":
      return "coreSys";
    case "CoreSysGrid":
    case "CoreSysGridSeq":
      return "grid";
    case "SoundBasic":
    case "SoundComplex":
      return "sound";
    default:
      return "entity";
  }
}

function iconForNodeType(type: SerializedNodeType, withRightMargin = false): ReactNode {
  return (
    <EditorIcon
      name={iconNameForNodeType(type)}
      {...(withRightMargin ? { style: { marginRight: 8 } } : {})}
    />
  );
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
  onNodeContextMenu: (node: SerializedNode, e: React.MouseEvent) => void,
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
      <span
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onNodeContextMenu(node, e);
        }}
      >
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
      </span>
    ),
    children: isInstance
      ? virtualChildren
      : node.children?.map((c) =>
          toTreeData(
            c,
            hostSceneId,
            scenes,
            missingSet,
            missingInstSet,
            cyclicInstSet,
            onNodeContextMenu,
          ),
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
  confirmBeforeDelete = true,
  onSelect,
  onAddNode,
  onDeleteNode,
  onReparentNode,
  onDropScene,
  onOpenObjectEditor,
}: HierarchyPanelProps) {
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [deleteHover, setDeleteHover] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    readonly id: string;
    readonly name: string;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    node: SerializedNode | null;
  } | null>(null);

  const missingSet = new Set(missingAssetNodeIds);
  const missingInstSet = new Set(missingSceneInstanceNodeIds);
  const cyclicInstSet = new Set(cyclicSceneInstanceNodeIds);

  const requestDeleteNode = (nodeId: string, label?: string) => {
    if (nodeId === scene.root.id) return;
    if (!confirmBeforeDelete) {
      onDeleteNode(nodeId);
      return;
    }
    setPendingDelete({ id: nodeId, name: label ?? nodeId });
  };

  const treeData = [
    toTreeData(
      scene.root,
      scene.id,
      scenes,
      missingSet,
      missingInstSet,
      cyclicInstSet,
      (node, e) => {
        onSelect({ kind: "node", nodeId: node.id });
        setContextMenu({ x: e.clientX, y: e.clientY, node });
      },
    ),
  ];

  const selectedLocalNodeId = selection?.kind === "node" ? selection.nodeId : null;
  const parentId = selectedLocalNodeId ?? scene.root.id;
  const selectedKey = encodeSelectionKey(selection);

  const handleDrop: TreeProps["onDrop"] = (info) => {
    const dragKey = String(info.dragNode.key);
    const targetKey = String(info.node.key);
    setDraggingNodeId(null);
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

  const contextMenuItems: MenuProps["items"] = contextMenu?.node
    ? [
        {
          key: "addChild",
          label: i18n.t("scene.addNode"),
          children: CREATABLE_TYPES.map((type) => ({
            key: `add-${type}`,
            icon: iconForNodeType(type, true),
            label: type,
            onClick: () => {
              onAddNode(contextMenu.node!.id, type);
              setContextMenu(null);
            },
          })),
        },
        ...(onOpenObjectEditor && contextMenu.node.type !== "Scene"
          ? [
              {
                key: "openObj",
                label: i18n.t("scene.openInObjectEditor"),
                onClick: () => {
                  onOpenObjectEditor(contextMenu.node!.id);
                  setContextMenu(null);
                },
              },
            ]
          : []),
        ...(contextMenu.node.id !== scene.root.id
          ? [
              { type: "divider" as const },
              {
                key: "delete",
                danger: true,
                label: i18n.t("scene.deleteNode"),
                onClick: () => {
                  const target = contextMenu.node!;
                  setContextMenu(null);
                  requestDeleteNode(target.id, target.name ?? target.id);
                },
              },
            ]
          : []),
      ]
    : [
        {
          key: "addRoot",
          label: i18n.t("scene.addNode"),
          children: CREATABLE_TYPES.map((type) => ({
            key: `root-${type}`,
            icon: iconForNodeType(type, true),
            label: type,
            onClick: () => {
              onAddNode(scene.root.id, type);
              setContextMenu(null);
            },
          })),
        },
        {
          key: "unselect",
          label: i18n.t("scene.unselect"),
          onClick: () => {
            onSelect(null);
            setContextMenu(null);
          },
        },
      ];

  return (
    <div
      style={{
        padding: 12,
        height: "100%",
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
      onClick={() => {
        if (contextMenu) setContextMenu(null);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(SCENE_DRAG_MIME)) {
          e.preventDefault();
        }
      }}
      onDrop={handleExternalDrop}
    >
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 10 }}>
        <Text strong>{i18n.t("scene.hierarchy")}</Text>
        <Dropdown
          menu={{
            items: CREATABLE_TYPES.map((type) => ({
              key: type,
              icon: iconForNodeType(type, true),
              label: type,
              onClick: () => onAddNode(parentId, type),
            })),
          }}
        >
          <Button type="primary" icon={<EditorIcon name="add" />}>
            {i18n.t("scene.addNode")}
          </Button>
        </Dropdown>
      </Space>

      <div
        style={{ overflowX: "auto", overflowY: "auto", flex: 1 }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onSelect(null);
          }
        }}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            setContextMenu({ x: e.clientX, y: e.clientY, node: null });
          }
        }}
      >
        <div
          style={{ width: "max-content", minWidth: "100%", minHeight: "100%" }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onSelect(null);
            }
          }}
        >
          <Tree
            blockNode
            draggable={(node) => {
              const key = String(node.key);
              return key !== scene.root.id && !key.startsWith(VIRTUAL_KEY_PREFIX);
            }}
            defaultExpandAll
            selectedKeys={selectedKey ? [selectedKey] : []}
            treeData={treeData}
            onSelect={(keys) => onSelect(keys[0] ? decodeTreeKey(String(keys[0])) : null)}
            onDragStart={(info) => setDraggingNodeId(String(info.node.key))}
            onDragEnd={() => {
              setDraggingNodeId(null);
              setDeleteHover(false);
            }}
            onDrop={handleDrop}
          />
        </div>
      </div>

      {/* Bright red drag-and-drop Delete Zone at bottom */}
      <div
        onDragOver={(e) => {
          if (draggingNodeId && draggingNodeId !== scene.root.id) {
            e.preventDefault();
            setDeleteHover(true);
          }
        }}
        onDragLeave={() => setDeleteHover(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDeleteHover(false);
          if (draggingNodeId && draggingNodeId !== scene.root.id) {
            const targetId = draggingNodeId;
            setDraggingNodeId(null);
            requestDeleteNode(targetId);
          }
        }}
        style={{
          marginTop: 10,
          padding: "10px 12px",
          borderRadius: 6,
          border: `2px dashed ${deleteHover ? "#ffffff" : "#ef4444"}`,
          backgroundColor: deleteHover
            ? "#dc2626"
            : draggingNodeId
              ? "rgba(220, 38, 38, 0.85)"
              : "rgba(220, 38, 38, 0.22)",
          color: deleteHover || draggingNodeId ? "#ffffff" : "#f87171",
          textAlign: "center",
          fontWeight: 600,
          fontSize: 12,
          userSelect: "none",
          transition: "background-color 0.1s ease, border-color 0.1s ease",
        }}
      >
        <Space size={6}>
          <EditorIcon name="delete" />
          <span>{i18n.t("scene.dragToDelete")}</span>
        </Space>
      </div>

      {contextMenu ? (
        <Dropdown
          open
          menu={{ items: contextMenuItems }}
          onOpenChange={(open) => {
            if (!open) setContextMenu(null);
          }}
        >
          <div
            style={{
              position: "fixed",
              left: contextMenu.x,
              top: contextMenu.y,
              width: 1,
              height: 1,
              pointerEvents: "none",
            }}
          />
        </Dropdown>
      ) : null}

      <Modal
        open={pendingDelete !== null}
        title={i18n.t("scene.deleteNodeConfirm", { name: pendingDelete?.name ?? "" })}
        okText={i18n.t("scene.deleteNode")}
        cancelText={i18n.t("object.cancelEdit")}
        okButtonProps={{ danger: true }}
        transitionName=""
        maskTransitionName=""
        onOk={() => {
          if (pendingDelete) {
            onDeleteNode(pendingDelete.id);
          }
          setPendingDelete(null);
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
