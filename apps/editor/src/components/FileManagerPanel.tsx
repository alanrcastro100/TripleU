import { DeleteOutlined, EditOutlined, UploadOutlined } from "@ant-design/icons";
import type { AssetEntry, AssetType, ProjectManifest } from "@tripleu/runtime";
import {
  Button,
  Form,
  Input,
  List,
  Modal,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import { useState } from "react";
import type { AssetReference } from "../core/asset-references.js";
import type { EditorI18n } from "../i18n/i18n.js";

const { Text } = Typography;

export const ASSET_DRAG_MIME = "application/x-tripleu-asset";

export interface FileManagerPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly onImportAsset: (opts: {
    sourcePath: string;
    targetRelPath: string;
    type: AssetType;
    key?: string;
  }) => Promise<void>;
  readonly onRenameMoveAsset: (opts: {
    assetId: string;
    newRelPath: string;
    newKey?: string;
  }) => Promise<void>;
  readonly onGetReferences: (assetId: string) => readonly AssetReference[];
  readonly onDeleteAsset: (assetId: string, force: boolean) => Promise<void>;
}

export function FileManagerPanel({
  i18n,
  manifest,
  onImportAsset,
  onRenameMoveAsset,
  onGetReferences,
  onDeleteAsset,
}: FileManagerPanelProps) {
  const [importOpen, setImportOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; entry: AssetEntry } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    refs: readonly AssetReference[];
  } | null>(null);

  const [importForm] = Form.useForm<{
    sourcePath: string;
    targetRelPath: string;
    type: AssetType;
  }>();
  const [renameForm] = Form.useForm<{ newRelPath: string; newKey: string }>();

  const assetEntries = Object.entries(manifest.assets);

  const handleImport = async () => {
    const vals = await importForm.validateFields();
    await onImportAsset(vals);
    setImportOpen(false);
    importForm.resetFields();
  };

  const handleRename = async () => {
    if (!renameTarget) return;
    const vals = await renameForm.validateFields();
    await onRenameMoveAsset({
      assetId: renameTarget.id,
      newRelPath: vals.newRelPath,
      newKey: vals.newKey,
    });
    setRenameTarget(null);
  };

  const requestDelete = async (assetId: string) => {
    const refs = onGetReferences(assetId);
    if (refs.length > 0) {
      setDeleteTarget({ id: assetId, refs });
    } else {
      await onDeleteAsset(assetId, true);
    }
  };

  return (
    <div style={{ padding: 16 }}>
      <Space style={{ marginBottom: 12, width: "100%", justifyContent: "space-between" }}>
        <Text strong>{i18n.t("files.title")}</Text>
        <Button type="primary" size="small" icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
          {i18n.t("files.import")}
        </Button>
      </Space>

      {assetEntries.length === 0 ? (
        <Text type="secondary">{i18n.t("files.empty")}</Text>
      ) : (
        <List
          size="small"
          bordered
          dataSource={assetEntries}
          renderItem={([id, entry]) => (
            <List.Item
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  ASSET_DRAG_MIME,
                  JSON.stringify({ assetId: id, assetType: entry.type, key: entry.key }),
                );
              }}
              actions={[
                <Button
                  key="rename"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() => {
                    setRenameTarget({ id, entry });
                    renameForm.setFieldsValue({ newRelPath: entry.path, newKey: entry.key });
                  }}
                >
                  {i18n.t("files.rename")}
                </Button>,
                <Button
                  key="del"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => void requestDelete(id)}
                >
                  {i18n.t("files.delete")}
                </Button>,
              ]}
            >
              <Space>
                <Tag>{entry.type}</Tag>
                <Text strong>{entry.key}</Text>
                <Text type="secondary">{entry.path}</Text>
              </Space>
            </List.Item>
          )}
        />
      )}

      <Modal
        title={i18n.t("files.import")}
        open={importOpen}
        onOk={() => void handleImport()}
        onCancel={() => setImportOpen(false)}
      >
        <Form
          form={importForm}
          layout="vertical"
          initialValues={{
            sourcePath: "/assets/sprite.png",
            targetRelPath: "assets/sprite.png",
            type: "texture",
          }}
        >
          <Form.Item name="type" label="Type" rules={[{ required: true }]}>
            <Select
              options={[
                { value: "texture", label: "texture" },
                { value: "audio", label: "audio" },
                { value: "font", label: "font" },
                { value: "bitmapFont", label: "bitmapFont" },
              ]}
            />
          </Form.Item>
          <Form.Item name="sourcePath" label="Source Path" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="targetRelPath" label="Project Relative Path" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={i18n.t("files.rename")}
        open={renameTarget !== null}
        onOk={() => void handleRename()}
        onCancel={() => setRenameTarget(null)}
      >
        <Form form={renameForm} layout="vertical">
          <Form.Item name="newRelPath" label="Path" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="newKey" label="Logical Key (assets.gen.ts)" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={i18n.t("files.deleteConfirmTitle", { count: deleteTarget?.refs.length ?? 0 })}
        open={deleteTarget !== null}
        okButtonProps={{ danger: true }}
        onOk={async () => {
          if (deleteTarget) {
            await onDeleteAsset(deleteTarget.id, true);
            setDeleteTarget(null);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      >
        <List
          size="small"
          dataSource={[...(deleteTarget?.refs ?? [])]}
          renderItem={(ref) => (
            <List.Item>
              <Text>
                {ref.sceneName} → {ref.nodeName} ({ref.field})
              </Text>
            </List.Item>
          )}
        />
      </Modal>
    </div>
  );
}
