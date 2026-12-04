import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import type {
  ProjectManifest,
  SerializedNode,
  SerializedScriptBinding,
  Transform2DData,
} from "@tripleu/runtime";
import {
  Button,
  Divider,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
} from "antd";
import { useState } from "react";
import type { EditorI18n } from "../i18n/i18n.js";

const { Text } = Typography;

export interface InspectorPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly node: SerializedNode | null;
  readonly onUpdateNode: (patch: Partial<SerializedNode>, label?: string) => void;
  readonly onUpdateTransform: (patch: Partial<Transform2DData>) => void;
  readonly onAttachScript: (binding: SerializedScriptBinding) => void;
  readonly onDetachScript: (index: number) => void;
}

const ENTITY_TYPES = new Set([
  "Entity",
  "EntitySprite",
  "EntityTilingSprite",
  "EntityText",
  "Camera",
]);

export function InspectorPanel({
  i18n,
  manifest,
  node,
  onUpdateNode,
  onUpdateTransform,
  onAttachScript,
  onDetachScript,
}: InspectorPanelProps) {
  const [selectedScriptId, setSelectedScriptId] = useState<string | undefined>(undefined);

  if (!node) {
    return (
      <div style={{ padding: 16 }}>
        <Text type="secondary">{i18n.t("scene.noSelection")}</Text>
      </div>
    );
  }

  const isEntity = ENTITY_TYPES.has(node.type);
  const tf = node.transform ?? {};
  const textureOptions = Object.entries(manifest.assets)
    .filter(([, a]) => a.type === "texture")
    .map(([id, a]) => ({ value: id, label: `${a.key} (${a.path})` }));
  const audioOptions = Object.entries(manifest.assets)
    .filter(([, a]) => a.type === "audio")
    .map(([id, a]) => ({ value: id, label: `${a.key} (${a.path})` }));
  const scriptOptions = Object.entries(manifest.scripts).map(([id, s]) => ({
    value: id,
    label: `${s.key} (${s.path})`,
  }));

  return (
    <div style={{ padding: 12, height: "100%", overflow: "auto" }}>
      <Text strong>{i18n.t("scene.inspector")}</Text>
      <Form layout="vertical" size="small" style={{ marginTop: 8 }}>
        <Form.Item label="Type">
          <Tag color="blue">{node.type}</Tag>
        </Form.Item>
        <Form.Item label="ID">
          <Input value={node.id} disabled />
        </Form.Item>
        <Form.Item label="Name">
          <Input
            value={node.name ?? node.id}
            onChange={(e) => onUpdateNode({ name: e.target.value }, "Rename node")}
          />
        </Form.Item>
        <Space>
          <Form.Item label="Enabled">
            <Switch
              checked={node.enabled !== false}
              onChange={(checked) => onUpdateNode({ enabled: checked }, "Toggle enabled")}
            />
          </Form.Item>
          {isEntity ? (
            <Form.Item label="Visible">
              <Switch
                checked={node.visible !== false}
                onChange={(checked) => onUpdateNode({ visible: checked }, "Toggle visible")}
              />
            </Form.Item>
          ) : null}
        </Space>

        {isEntity ? (
          <>
            <Space>
              <Form.Item label="Space">
                <Select
                  style={{ width: 100 }}
                  value={node.space ?? "world"}
                  options={[
                    { value: "world", label: "world" },
                    { value: "screen", label: "screen" },
                  ]}
                  onChange={(space) => onUpdateNode({ space }, "Change render space")}
                />
              </Form.Item>
              <Form.Item label="zIndex">
                <InputNumber
                  value={node.zIndex ?? 0}
                  onChange={(v) => {
                    if (typeof v === "number") onUpdateNode({ zIndex: v }, "Change zIndex");
                  }}
                />
              </Form.Item>
            </Space>

            <Divider orientation="left" plain>
              Transform
            </Divider>
            <Space>
              <Form.Item label="X">
                <InputNumber
                  value={tf.x ?? 0}
                  onChange={(v) => {
                    if (typeof v === "number") onUpdateTransform({ x: v });
                  }}
                />
              </Form.Item>
              <Form.Item label="Y">
                <InputNumber
                  value={tf.y ?? 0}
                  onChange={(v) => {
                    if (typeof v === "number") onUpdateTransform({ y: v });
                  }}
                />
              </Form.Item>
            </Space>
            <Space>
              <Form.Item label="Rotation (rad)">
                <InputNumber
                  step={0.1}
                  value={tf.rotation ?? 0}
                  onChange={(v) => {
                    if (typeof v === "number") onUpdateTransform({ rotation: v });
                  }}
                />
              </Form.Item>
              <Form.Item label="Scale X">
                <InputNumber
                  step={0.1}
                  value={tf.scaleX ?? 1}
                  onChange={(v) => {
                    if (typeof v === "number") onUpdateTransform({ scaleX: v });
                  }}
                />
              </Form.Item>
              <Form.Item label="Scale Y">
                <InputNumber
                  step={0.1}
                  value={tf.scaleY ?? 1}
                  onChange={(v) => {
                    if (typeof v === "number") onUpdateTransform({ scaleY: v });
                  }}
                />
              </Form.Item>
            </Space>
          </>
        ) : null}

        {node.type === "EntitySprite" || node.type === "EntityTilingSprite" ? (
          <>
            <Divider orientation="left" plain>
              Visual
            </Divider>
            <Form.Item label="Texture Asset">
              <Select
                allowClear
                value={node.assetId}
                options={textureOptions}
                onChange={(assetId) => onUpdateNode({ assetId: assetId ?? "" }, "Set texture")}
              />
            </Form.Item>
            <Form.Item label="Alpha">
              <InputNumber
                min={0}
                max={1}
                step={0.1}
                value={node.alpha ?? 1}
                onChange={(v) => {
                  if (typeof v === "number") onUpdateNode({ alpha: v }, "Set alpha");
                }}
              />
            </Form.Item>
          </>
        ) : null}

        {node.type === "EntityText" ? (
          <>
            <Divider orientation="left" plain>
              Text
            </Divider>
            <Form.Item label="Text">
              <Input
                value={node.text ?? ""}
                onChange={(e) => onUpdateNode({ text: e.target.value }, "Update text")}
              />
            </Form.Item>
          </>
        ) : null}

        {node.type === "SoundBasic" ? (
          <>
            <Divider orientation="left" plain>
              Audio
            </Divider>
            <Form.Item label="Audio Asset">
              <Select
                allowClear
                value={node.assetId}
                options={audioOptions}
                onChange={(assetId) => onUpdateNode({ assetId: assetId ?? "" }, "Set audio")}
              />
            </Form.Item>
          </>
        ) : null}

        <Divider orientation="left" plain>
          Scripts
        </Divider>
        {(node.scripts ?? []).map((binding, idx) => (
          <Space key={`${binding.scriptId}-${idx}`} style={{ marginBottom: 6 }}>
            <Text code>{manifest.scripts[binding.scriptId]?.key ?? binding.scriptId}</Text>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => onDetachScript(idx)}
            />
          </Space>
        ))}
        <Space style={{ width: "100%" }}>
          <Select
            style={{ width: 180 }}
            placeholder="Select script"
            value={selectedScriptId}
            options={scriptOptions}
            onChange={(val) => setSelectedScriptId(val)}
          />
          <Button
            size="small"
            icon={<PlusOutlined />}
            disabled={!selectedScriptId}
            onClick={() => {
              if (selectedScriptId) {
                onAttachScript({ scriptId: selectedScriptId });
                setSelectedScriptId(undefined);
              }
            }}
          />
        </Space>
      </Form>
    </div>
  );
}
