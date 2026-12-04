import {
  ApartmentOutlined,
  AppstoreOutlined,
  BorderOutlined,
  DeleteOutlined,
  FontSizeOutlined,
  PictureOutlined,
  PlusOutlined,
  SettingOutlined,
  SoundOutlined,
  TableOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import type { SceneDocument, SerializedNode, SerializedNodeType } from "@tripleu/runtime";
import { Button, Dropdown, Space, Tag, Tree, Typography } from "antd";
import type { DataNode, TreeProps } from "antd/es/tree";
import type { ReactNode } from "react";
import type { EditorI18n } from "../i18n/i18n.js";

const { Text } = Typography;

export interface HierarchyPanelProps {
  readonly i18n: EditorI18n;
  readonly scene: SceneDocument;
  readonly selectedNodeId: string | null;
  readonly missingAssetNodeIds: readonly string[];
  readonly onSelectNode: (nodeId: string | null) => void;
  readonly onAddNode: (parentId: string, type: SerializedNodeType) => void;
  readonly onDeleteNode: (nodeId: string) => void;
  readonly onReparentNode: (nodeId: string, newParentId: string, insertIndex?: number) => void;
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
];

function iconForNodeType(type: SerializedNodeType): ReactNode {
  switch (type) {
    case "Scene":
      return <ApartmentOutlined />;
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

function toTreeData(
  node: SerializedNode,
  missingSet: ReadonlySet<string>,
): DataNode {
  return {
    key: node.id,
    title: (
      <Space size={6} style={{ whiteSpace: "nowrap" }}>
        {iconForNodeType(node.type)}
        <Text>{node.name ?? node.id}</Text>
        {missingSet.has(node.id) ? (
          <Tag color="error" style={{ fontSize: 11, lineHeight: "18px", margin: 0 }}>
            !
          </Tag>
        ) : null}
      </Space>
    ),
    children: node.children?.map((c) => toTreeData(c, missingSet)),
  };
}

export function HierarchyPanel({
  i18n,
  scene,
  selectedNodeId,
  missingAssetNodeIds,
  onSelectNode,
  onAddNode,
  onDeleteNode,
  onReparentNode,
}: HierarchyPanelProps) {
  const missingSet = new Set(missingAssetNodeIds);
  const treeData = [toTreeData(scene.root, missingSet)];
  const parentId = selectedNodeId ?? scene.root.id;

  const handleDrop: TreeProps["onDrop"] = (info) => {
    const dragId = String(info.dragNode.key);
    const targetId = String(info.node.key);
    if (dragId === scene.root.id || dragId === targetId) return;
    onReparentNode(dragId, targetId);
  };

  return (
    <div style={{ padding: 12, height: "100%", display: "flex", flexDirection: "column" }}>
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
            disabled={!selectedNodeId || selectedNodeId === scene.root.id}
            onClick={() => {
              if (selectedNodeId) onDeleteNode(selectedNodeId);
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
            selectedKeys={selectedNodeId ? [selectedNodeId] : []}
            treeData={treeData}
            onSelect={(keys) => onSelectNode(keys[0] ? String(keys[0]) : null)}
            onDrop={handleDrop}
          />
        </div>
      </div>
    </div>
  );
}
