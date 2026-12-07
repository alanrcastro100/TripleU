import {
  ApartmentOutlined,
  DeleteOutlined,
  EditOutlined,
  FolderOpenOutlined,
  InboxOutlined,
  PlusOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import type { AssetEntry, AssetType, ProjectManifest } from "@tripleu/runtime";
import {
  Button,
  Divider,
  Dropdown,
  Form,
  Input,
  List,
  Modal,
  Select,
  Space,
  Tag,
  Tree,
  Typography,
  Upload,
} from "antd";
import type { DataNode } from "antd/es/tree";
import { useMemo, useState } from "react";
import { inferAssetTypeFromFilename } from "../core/AssetManagerService.js";
import type { AssetReference } from "../core/asset-references.js";
import type { EditorI18n } from "../i18n/i18n.js";
import { EditorIcon } from "./EditorIcon.js";

const { Text } = Typography;

export const ASSET_DRAG_MIME = "application/x-tripleu-asset";
export const SCENE_DRAG_MIME = "application/x-tripleu-scene";

export interface FileManagerPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly activeSceneId?: string;
  readonly assetUrls?: Readonly<Record<string, string>>;
  readonly onOpenScene?: (sceneId: string) => void;
  readonly onCreateScene?: (opts: { name: string; relPath: string }) => Promise<void>;
  readonly onImportAsset: (opts: {
    sourcePath?: string;
    content?: Uint8Array;
    file?: File;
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

function stripAssetPrefix(key: string): string {
  return key.replace(/^(textures|audio|fonts|scenes|scripts)\./, "");
}

interface FolderNode {
  readonly name: string;
  readonly path: string;
  readonly folders: Map<string, FolderNode>;
  readonly files: Array<{ readonly id: string; readonly entry: AssetEntry; readonly fileName: string }>;
}

function buildAssetFolderTree(
  entries: readonly [string, AssetEntry][],
  assetUrls: Readonly<Record<string, string>> | undefined,
  onRename: (id: string, entry: AssetEntry) => void,
  onDelete: (id: string) => void,
  onContext: (id: string, entry: AssetEntry, e: React.MouseEvent) => void,
  i18n: EditorI18n,
): DataNode[] {
  const root: FolderNode = { name: "", path: "", folders: new Map(), files: [] };

  for (const [id, entry] of entries) {
    const parts = entry.path.replace(/\\/g, "/").split("/").filter(Boolean);
    const fileName = parts.pop() ?? entry.path;
    let cur = root;
    let accPath = "";
    for (const seg of parts) {
      accPath = accPath ? `${accPath}/${seg}` : seg;
      let child = cur.folders.get(seg);
      if (!child) {
        child = { name: seg, path: accPath, folders: new Map(), files: [] };
        cur.folders.set(seg, child);
      }
      cur = child;
    }
    cur.files.push({ id, entry, fileName });
  }

  const toDataNodes = (folder: FolderNode): DataNode[] => {
    const nodes: DataNode[] = [];
    const sortedFolders = [...folder.folders.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const sub of sortedFolders) {
      nodes.push({
        key: `folder::${sub.path}`,
        selectable: false,
        title: (
          <Space size={6}>
            <EditorIcon name="folder" />
            <Text strong>{sub.name}</Text>
          </Space>
        ),
        children: toDataNodes(sub),
      });
    }

    const sortedFiles = [...folder.files].sort((a, b) => a.fileName.localeCompare(b.fileName));
    for (const { id, entry, fileName } of sortedFiles) {
      nodes.push({
        key: `asset::${id}`,
        isLeaf: true,
        title: (
          <div
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(
                ASSET_DRAG_MIME,
                JSON.stringify({ assetId: id, assetType: entry.type, key: entry.key }),
              );
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onContext(id, entry, e);
            }}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              width: "100%",
              paddingRight: 4,
            }}
          >
            <Space size={8}>
              {entry.type === "texture" && assetUrls?.[id] ? (
                <img
                  src={assetUrls[id]}
                  alt={entry.key}
                  style={{
                    width: 24,
                    height: 24,
                    objectFit: "contain",
                    borderRadius: 4,
                    background: "#0f172a",
                    border: "1px solid rgba(148,163,184,0.3)",
                  }}
                />
              ) : null}
              <Text strong>{stripAssetPrefix(entry.key)}</Text>
              <Text type="secondary">({fileName})</Text>
              <Tag style={{ margin: 0 }}>{entry.type}</Tag>
            </Space>
            <Space size={4}>
              <Button
                size="small"
                icon={<EditOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onRename(id, entry);
                }}
              >
                {i18n.t("files.rename")}
              </Button>
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(id);
                }}
              >
                {i18n.t("files.delete")}
              </Button>
            </Space>
          </div>
        ),
      });
    }

    return nodes;
  };

  return toDataNodes(root);
}

export function FileManagerPanel({
  i18n,
  manifest,
  activeSceneId,
  assetUrls,
  onOpenScene,
  onCreateScene,
  onImportAsset,
  onRenameMoveAsset,
  onGetReferences,
  onDeleteAsset,
}: FileManagerPanelProps) {
  const [importOpen, setImportOpen] = useState(false);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [pickedPreviewUrl, setPickedPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [newSceneOpen, setNewSceneOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; entry: AssetEntry } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    refs: readonly AssetReference[];
  } | null>(null);
  const [assetContextMenu, setAssetContextMenu] = useState<{
    x: number;
    y: number;
    id: string;
    entry: AssetEntry;
  } | null>(null);

  const [importForm] = Form.useForm<{
    targetRelPath: string;
    type: AssetType;
  }>();
  const [sceneForm] = Form.useForm<{ name: string; relPath: string }>();
  const [renameForm] = Form.useForm<{ newRelPath: string; newKey: string }>();

  const assetEntries = Object.entries(manifest.assets);
  const sceneEntries = Object.entries(manifest.scenes);

  const assetTreeData = useMemo(
    () =>
      buildAssetFolderTree(
        assetEntries,
        assetUrls,
        (id, entry) => {
          setRenameTarget({ id, entry });
          renameForm.setFieldsValue({ newRelPath: entry.path, newKey: entry.key });
        },
        (id) => {
          void requestDelete(id);
        },
        (id, entry, e) => {
          setAssetContextMenu({ x: e.clientX, y: e.clientY, id, entry });
        },
        i18n,
      ),
    [assetEntries, assetUrls, i18n],
  );

  const handleCreateScene = async () => {
    if (!onCreateScene) return;
    const vals = await sceneForm.validateFields();
    await onCreateScene(vals);
    setNewSceneOpen(false);
    sceneForm.resetFields();
  };

  const resetImportModal = () => {
    if (pickedPreviewUrl) {
      URL.revokeObjectURL(pickedPreviewUrl);
    }
    setPickedFile(null);
    setPickedPreviewUrl(null);
    setFileError(null);
    importForm.resetFields();
  };

  const handleImport = async () => {
    if (!pickedFile) {
      setFileError(i18n.t("files.selectFileRequired"));
      return;
    }
    const vals = await importForm.validateFields();
    const bytes = new Uint8Array(await pickedFile.arrayBuffer());
    await onImportAsset({
      content: bytes,
      file: pickedFile,
      targetRelPath: vals.targetRelPath,
      type: vals.type,
    });
    setImportOpen(false);
    resetImportModal();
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
        <Space>
          <Text strong>{i18n.t("files.scenesTitle")}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {i18n.t("files.dragSceneHint")}
          </Text>
        </Space>
        {onCreateScene ? (
          <Button
            size="small"
            icon={<PlusOutlined />}
            onClick={() => setNewSceneOpen(true)}
          >
            {i18n.t("files.newScene")}
          </Button>
        ) : null}
      </Space>

      <List
        size="small"
        bordered
        style={{ marginBottom: 16 }}
        dataSource={sceneEntries}
        renderItem={([id, entry]) => (
          <List.Item
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(
                SCENE_DRAG_MIME,
                JSON.stringify({ sceneId: id, key: entry.key, path: entry.path }),
              );
            }}
            actions={
              onOpenScene
                ? [
                    <Button
                      key="open"
                      size="small"
                      type={id === activeSceneId ? "primary" : "default"}
                      icon={<FolderOpenOutlined />}
                      onClick={() => onOpenScene(id)}
                    >
                      {i18n.t("files.openScene")}
                    </Button>,
                  ]
                : undefined
            }
          >
            <Space>
              <ApartmentOutlined />
              <Text strong>{entry.key}</Text>
              <Text type="secondary">{entry.path}</Text>
              {id === activeSceneId ? <Tag color="blue">{i18n.t("scene.activeScene")}</Tag> : null}
            </Space>
          </List.Item>
        )}
      />

      <Divider style={{ margin: "12px 0" }} />

      <Space style={{ marginBottom: 12, width: "100%", justifyContent: "space-between" }}>
        <Text strong>{i18n.t("files.title")}</Text>
        <Button type="primary" size="small" icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
          {i18n.t("files.import")}
        </Button>
      </Space>

      {assetEntries.length === 0 ? (
        <Text type="secondary">{i18n.t("files.empty")}</Text>
      ) : (
        <div
          style={{
            border: "1px solid rgba(148,163,184,0.25)",
            borderRadius: 6,
            padding: 8,
          }}
        >
          <Tree blockNode defaultExpandAll selectable={false} treeData={assetTreeData} />
        </div>
      )}

      {assetContextMenu ? (
        <Dropdown
          open
          menu={{
            items: [
              {
                key: "rename",
                icon: <EditOutlined />,
                label: i18n.t("files.rename"),
                onClick: () => {
                  const target = assetContextMenu;
                  setAssetContextMenu(null);
                  setRenameTarget({ id: target.id, entry: target.entry });
                  renameForm.setFieldsValue({
                    newRelPath: target.entry.path,
                    newKey: target.entry.key,
                  });
                },
              },
              {
                key: "delete",
                danger: true,
                icon: <DeleteOutlined />,
                label: i18n.t("files.delete"),
                onClick: () => {
                  const targetId = assetContextMenu.id;
                  setAssetContextMenu(null);
                  void requestDelete(targetId);
                },
              },
            ],
          }}
          onOpenChange={(open) => {
            if (!open) setAssetContextMenu(null);
          }}
        >
          <div
            style={{
              position: "fixed",
              left: assetContextMenu.x,
              top: assetContextMenu.y,
              width: 1,
              height: 1,
              pointerEvents: "none",
            }}
          />
        </Dropdown>
      ) : null}

      <Modal
        open={newSceneOpen}
        title={i18n.t("files.newScene")}
        transitionName=""
        maskTransitionName=""
        onOk={() => void handleCreateScene()}
        onCancel={() => setNewSceneOpen(false)}
      >
        <Form
          form={sceneForm}
          layout="vertical"
          initialValues={{ name: "NewScene", relPath: "scenes/new-scene.u3scene.json" }}
        >
          <Form.Item name="name" label={i18n.t("files.sceneName")} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="relPath" label={i18n.t("files.scenePath")} rules={[{ required: true }]}>
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={i18n.t("files.import")}
        open={importOpen}
        transitionName=""
        maskTransitionName=""
        onOk={() => void handleImport()}
        onCancel={() => {
          setImportOpen(false);
          resetImportModal();
        }}
      >
        <Form
          form={importForm}
          layout="vertical"
          initialValues={{
            targetRelPath: "assets/",
            type: "texture",
          }}
        >
          <Form.Item validateStatus={fileError ? "error" : undefined} help={fileError}>
            <Upload.Dragger
              multiple={false}
              maxCount={1}
              accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.ogg,.wav,.mp3,.flac,.m4a,.ttf,.otf,.woff,.woff2,.fnt"
              fileList={
                pickedFile
                  ? [
                      {
                        uid: pickedFile.name,
                        name: pickedFile.name,
                        status: "done",
                        size: pickedFile.size,
                      },
                    ]
                  : []
              }
              beforeUpload={(file) => {
                if (pickedPreviewUrl) URL.revokeObjectURL(pickedPreviewUrl);
                const inferredType = inferAssetTypeFromFilename(file.name);
                const folder =
                  inferredType === "audio"
                    ? "audio"
                    : inferredType === "font" || inferredType === "bitmapFont"
                      ? "fonts"
                      : "assets";
                setPickedFile(file);
                setFileError(null);
                setPickedPreviewUrl(
                  inferredType === "texture" ? URL.createObjectURL(file) : null,
                );
                importForm.setFieldsValue({
                  type: inferredType,
                  targetRelPath: `${folder}/${file.name}`,
                });
                return false;
              }}
              onRemove={() => {
                if (pickedPreviewUrl) URL.revokeObjectURL(pickedPreviewUrl);
                setPickedFile(null);
                setPickedPreviewUrl(null);
              }}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">{i18n.t("files.dropOrBrowse")}</p>
              <p className="ant-upload-hint">{i18n.t("files.dropHint")}</p>
            </Upload.Dragger>
          </Form.Item>

          {pickedPreviewUrl ? (
            <div style={{ textAlign: "center", marginBottom: 12 }}>
              <img
                src={pickedPreviewUrl}
                alt={pickedFile?.name ?? "preview"}
                style={{
                  maxWidth: 160,
                  maxHeight: 120,
                  objectFit: "contain",
                  borderRadius: 6,
                  background: "#0f172a",
                  padding: 4,
                  border: "1px solid rgba(148,163,184,0.3)",
                }}
              />
            </div>
          ) : null}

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
          <Form.Item
            name="targetRelPath"
            label={i18n.t("files.targetPath")}
            rules={[{ required: true }]}
          >
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={i18n.t("files.rename")}
        open={renameTarget !== null}
        transitionName=""
        maskTransitionName=""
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
        transitionName=""
        maskTransitionName=""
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
