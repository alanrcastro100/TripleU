import {
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  FolderOpenOutlined,
  PlusOutlined,
  RollbackOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import type {
  ProjectManifest,
  SerializedNode,
  SerializedScriptBinding,
  Transform2DData,
} from "@tripleu/runtime";
import {
  Alert,
  Button,
  Card,
  ColorPicker,
  Divider,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { useState, type ReactNode } from "react";
import type { InstanceChildInspection } from "../core/scene-instance-editor.js";
import type { EditorI18n } from "../i18n/i18n.js";

const { Text } = Typography;

export interface InspectorPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly node: SerializedNode | null;
  readonly instanceInspection?: InstanceChildInspection | null;
  readonly onUpdateNode: (patch: Partial<SerializedNode>, label?: string) => void;
  readonly onUpdateTransform: (patch: Partial<Transform2DData>) => void;
  readonly onAttachScript: (binding: SerializedScriptBinding) => void;
  readonly onDetachScript: (index: number) => void;
  readonly onSetInstanceOverride?: (patch: Partial<SerializedNode>, label?: string) => void;
  readonly onRevertOverrideField?: (fieldPath: string) => void;
  readonly onRevertAllOverrides?: (relativePath?: string) => void;
  readonly onPruneStaleOverrides?: () => void;
  readonly onOpenSourceScene?: (sourceSceneId: string) => void;
  readonly onUnselect?: () => void;
  readonly onOpenObjectEditor?: (nodeId: string) => void;
}

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

function roundDisplay(n: number): number {
  return Math.round(n * 100) / 100;
}

function stripAssetPrefix(key: string): string {
  return key.replace(/^(textures|audio|fonts|scenes|scripts)\./, "");
}

const ENTITY_TYPES = new Set([
  "Entity",
  "EntitySprite",
  "EntityTilingSprite",
  "EntityText",
  "Camera",
]);

function OverrideFieldLabel({
  label,
  fieldPath,
  overriddenFields,
  onRevert,
  revertTooltip,
}: {
  readonly label: string;
  readonly fieldPath: string;
  readonly overriddenFields?: ReadonlySet<string>;
  readonly onRevert?: (fieldPath: string) => void;
  readonly revertTooltip: string;
}): ReactNode {
  const isOverridden = overriddenFields?.has(fieldPath) ?? false;
  if (!isOverridden) return label;
  return (
    <Space size={4}>
      <span
        style={{
          display: "inline-block",
          width: 7,
          height: 7,
          borderRadius: "50%",
          backgroundColor: "#d97706",
        }}
      />
      <span>{label}</span>
      {onRevert ? (
        <Tooltip title={revertTooltip}>
          <Button
            type="text"
            size="small"
            icon={<UndoOutlined style={{ fontSize: 11 }} />}
            style={{ width: 20, height: 20, padding: 0 }}
            onClick={(e) => {
              e.stopPropagation();
              onRevert(fieldPath);
            }}
          />
        </Tooltip>
      ) : null}
    </Space>
  );
}

export function InspectorPanel({
  i18n,
  manifest,
  node,
  instanceInspection,
  onUpdateNode,
  onUpdateTransform,
  onAttachScript,
  onDetachScript,
  onSetInstanceOverride,
  onRevertOverrideField,
  onRevertAllOverrides,
  onPruneStaleOverrides,
  onOpenSourceScene,
  onUnselect,
  onOpenObjectEditor,
}: InspectorPanelProps) {
  const [selectedScriptId, setSelectedScriptId] = useState<string | undefined>(undefined);

  const isInstanceMode = Boolean(instanceInspection);
  const displayNode = isInstanceMode ? instanceInspection?.effectiveNode ?? null : node;
  const overriddenFields = instanceInspection?.overriddenFields;
  const revertTooltip = i18n.t("scene.instance.revertField");

  const applyNodePatch = (patch: Partial<SerializedNode>, label?: string) => {
    if (isInstanceMode && onSetInstanceOverride) {
      onSetInstanceOverride(patch, label);
    } else {
      onUpdateNode(patch, label);
    }
  };

  const applyTransformPatch = (patch: Partial<Transform2DData>) => {
    if (isInstanceMode && onSetInstanceOverride) {
      onSetInstanceOverride({ transform: patch }, "Override transform");
    } else {
      onUpdateTransform(patch);
    }
  };

  if (!displayNode && !instanceInspection) {
    return (
      <div style={{ padding: 16 }}>
        <Text type="secondary">{i18n.t("scene.noSelection")}</Text>
      </div>
    );
  }

  const isEntity = displayNode ? ENTITY_TYPES.has(displayNode.type) : false;
  const tf = displayNode?.transform ?? {};
  const textureOptions = Object.entries(manifest.assets)
    .filter(([, a]) => a.type === "texture")
    .map(([id, a]) => ({ value: id, label: `${stripAssetPrefix(a.key)} (${a.path})` }));
  const audioOptions = Object.entries(manifest.assets)
    .filter(([, a]) => a.type === "audio")
    .map(([id, a]) => ({ value: id, label: `${stripAssetPrefix(a.key)} (${a.path})` }));
  const scriptOptions = Object.entries(manifest.scripts).map(([id, s]) => ({
    value: id,
    label: `${stripAssetPrefix(s.key)} (${s.path})`,
  }));

  const labelFor = (label: string, fieldPath: string) => (
    <OverrideFieldLabel
      label={label}
      fieldPath={fieldPath}
      {...(overriddenFields ? { overriddenFields } : {})}
      {...(onRevertOverrideField ? { onRevert: onRevertOverrideField } : {})}
      revertTooltip={revertTooltip}
    />
  );

  return (
    <div style={{ padding: 12, height: "100%", overflow: "auto" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 8,
        }}
      >
        <Text strong>{i18n.t("scene.inspector")}</Text>
        <Space size={6}>
          {onOpenObjectEditor && displayNode && !isInstanceMode && displayNode.type !== "Scene" ? (
            <Tooltip title={i18n.t("scene.openInObjectEditor")}>
              <Button
                size="small"
                icon={<EditOutlined />}
                onClick={() => onOpenObjectEditor(displayNode.id)}
              >
                {i18n.t("nav.objectEditor")}
              </Button>
            </Tooltip>
          ) : null}
          {onUnselect ? (
            <Tooltip title={i18n.t("scene.unselect")}>
              <Button size="small" icon={<CloseOutlined />} onClick={onUnselect} />
            </Tooltip>
          ) : null}
        </Space>
      </div>

      {instanceInspection ? (
        <Card size="small" style={{ marginTop: 8, marginBottom: 10 }}>
          <Space direction="vertical" size={6} style={{ width: "100%" }}>
            <Space style={{ width: "100%", justifyContent: "space-between" }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {i18n.t("scene.instance.source")}:{" "}
                <Text strong>
                  {instanceInspection.sourceSceneName ?? instanceInspection.sourceSceneId}
                </Text>
              </Text>
              <Tag color="purple" style={{ margin: 0 }}>
                {instanceInspection.relativePath}
              </Tag>
            </Space>
            <Space wrap size={6}>
              {onOpenSourceScene && instanceInspection.sourceSceneName ? (
                <Button
                  size="small"
                  icon={<FolderOpenOutlined />}
                  onClick={() => onOpenSourceScene(instanceInspection.sourceSceneId)}
                >
                  {i18n.t("scene.instance.openSource")}
                </Button>
              ) : null}
              {onRevertAllOverrides ? (
                <Button
                  size="small"
                  icon={<RollbackOutlined />}
                  disabled={instanceInspection.overriddenFields.size === 0}
                  onClick={() => onRevertAllOverrides(instanceInspection.relativePath)}
                >
                  {i18n.t("scene.instance.revertAll")}
                </Button>
              ) : null}
            </Space>
          </Space>
        </Card>
      ) : null}

      {instanceInspection?.missingSceneId ? (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 10 }}
          message={i18n.t("scene.instance.missingSource", {
            sceneId: instanceInspection.missingSceneId,
          })}
        />
      ) : null}

      {instanceInspection?.cycle ? (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 10 }}
          message={i18n.t("scene.instance.cycleError", {
            cycle: instanceInspection.cycle.join(" → "),
          })}
        />
      ) : null}

      {instanceInspection && instanceInspection.staleOverridePaths.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 10 }}
          message={i18n.t("scene.instance.staleOverrides", {
            paths: instanceInspection.staleOverridePaths.join(", "),
          })}
          action={
            onPruneStaleOverrides ? (
              <Button size="small" onClick={onPruneStaleOverrides}>
                {i18n.t("scene.instance.pruneStale")}
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {displayNode ? (
        <Form layout="vertical" size="small" style={{ marginTop: 8 }}>
          <Form.Item label="Type">
            <Tag color="blue">{displayNode.type}</Tag>
          </Form.Item>
          <Form.Item label="ID">
            <Input value={displayNode.id} disabled />
          </Form.Item>
          <Form.Item label={labelFor("Name", "name")}>
            <Input
              value={displayNode.name ?? displayNode.id}
              onChange={(e) => applyNodePatch({ name: e.target.value }, "Rename node")}
            />
          </Form.Item>
          <Space>
            <Form.Item label={labelFor("Enabled", "enabled")}>
              <Switch
                checked={displayNode.enabled !== false}
                onChange={(checked) => applyNodePatch({ enabled: checked }, "Toggle enabled")}
              />
            </Form.Item>
            {isEntity ? (
              <Form.Item label={labelFor("Visible", "visible")}>
                <Switch
                  checked={displayNode.visible !== false}
                  onChange={(checked) => applyNodePatch({ visible: checked }, "Toggle visible")}
                />
              </Form.Item>
            ) : null}
          </Space>

          {isEntity ? (
            <>
              <Space>
                <Form.Item label={labelFor("Space", "space")}>
                  <Select
                    style={{ width: 100 }}
                    value={displayNode.space ?? "world"}
                    options={[
                      { value: "world", label: "world" },
                      { value: "screen", label: "screen" },
                    ]}
                    onChange={(space) => applyNodePatch({ space }, "Change render space")}
                  />
                </Form.Item>
                <Form.Item label={labelFor("zIndex", "zIndex")}>
                  <InputNumber
                    value={displayNode.zIndex ?? 0}
                    onChange={(v) => {
                      if (typeof v === "number") applyNodePatch({ zIndex: v }, "Change zIndex");
                    }}
                  />
                </Form.Item>
              </Space>

              <Divider orientation="left" plain>
                Transform
              </Divider>
              <Space>
                <Form.Item label={labelFor("X", "transform.x")}>
                  <InputNumber
                    precision={2}
                    value={roundDisplay(tf.x ?? 0)}
                    onChange={(v) => {
                      if (typeof v === "number") applyTransformPatch({ x: roundDisplay(v) });
                    }}
                  />
                </Form.Item>
                <Form.Item label={labelFor("Y", "transform.y")}>
                  <InputNumber
                    precision={2}
                    value={roundDisplay(tf.y ?? 0)}
                    onChange={(v) => {
                      if (typeof v === "number") applyTransformPatch({ y: roundDisplay(v) });
                    }}
                  />
                </Form.Item>
              </Space>
              <Space>
                <Form.Item label={labelFor("Rotation (°)", "transform.rotation")}>
                  <InputNumber
                    step={5}
                    precision={2}
                    value={roundDisplay((tf.rotation ?? 0) * RAD_TO_DEG)}
                    onChange={(v) => {
                      if (typeof v === "number") {
                        applyTransformPatch({ rotation: Number((v * DEG_TO_RAD).toFixed(6)) });
                      }
                    }}
                  />
                </Form.Item>
                {displayNode.type !== "Camera" ? (
                  <>
                    <Form.Item label={labelFor("Scale X", "transform.scaleX")}>
                      <InputNumber
                        step={0.1}
                        precision={2}
                        value={roundDisplay(tf.scaleX ?? 1)}
                        onChange={(v) => {
                          if (typeof v === "number") applyTransformPatch({ scaleX: roundDisplay(v) });
                        }}
                      />
                    </Form.Item>
                    <Form.Item label={labelFor("Scale Y", "transform.scaleY")}>
                      <InputNumber
                        step={0.1}
                        precision={2}
                        value={roundDisplay(tf.scaleY ?? 1)}
                        onChange={(v) => {
                          if (typeof v === "number") applyTransformPatch({ scaleY: roundDisplay(v) });
                        }}
                      />
                    </Form.Item>
                  </>
                ) : null}
              </Space>
            </>
          ) : null}

          {displayNode.type === "EntitySprite" || displayNode.type === "EntityTilingSprite" ? (
            <>
              <Divider orientation="left" plain>
                Visual
              </Divider>
              <Form.Item label={labelFor("Texture Asset", "assetId")}>
                <Select
                  allowClear
                  value={displayNode.assetId}
                  options={textureOptions}
                  onChange={(assetId) =>
                    applyNodePatch({ assetId: assetId ?? "" }, "Set texture")
                  }
                />
              </Form.Item>
              <Form.Item label={labelFor("Alpha", "alpha")}>
                <InputNumber
                  min={0}
                  max={1}
                  step={0.1}
                  value={displayNode.alpha ?? 1}
                  onChange={(v) => {
                    if (typeof v === "number") applyNodePatch({ alpha: v }, "Set alpha");
                  }}
                />
              </Form.Item>
            </>
          ) : null}

          {displayNode.type === "EntityText" ? (
            <>
              <Divider orientation="left" plain>
                Text
              </Divider>
              <Form.Item label={labelFor("Text", "text")}>
                <Input
                  value={displayNode.text ?? ""}
                  onChange={(e) => applyNodePatch({ text: e.target.value }, "Update text")}
                />
              </Form.Item>
            </>
          ) : null}

          {displayNode.type === "Scene" ? (
            <>
              <Divider orientation="left" plain>
                {i18n.t("scene.background")}
              </Divider>
              <Form.Item label={i18n.t("scene.backgroundColor")}>
                <ColorPicker
                  showText
                  value={
                    typeof displayNode.editor?.backgroundColor === "string"
                      ? displayNode.editor.backgroundColor
                      : "#0f172a"
                  }
                  onChangeComplete={(color) => {
                    const hex = color.toHexString();
                    const rgb = color.toRgb();
                    const alpha = typeof rgb.a === "number" ? Number(rgb.a.toFixed(3)) : 1;
                    applyNodePatch(
                      {
                        editor: {
                          ...(displayNode.editor ?? {}),
                          backgroundColor: color.toRgbString(),
                          backgroundHex: hex,
                          backgroundAlpha: alpha,
                        },
                      },
                      "Set scene background color",
                    );
                  }}
                />
              </Form.Item>
            </>
          ) : null}

          {displayNode.type === "CoreSysGrid" || displayNode.type === "CoreSysGridSeq" ? (
            <>
              <Divider orientation="left" plain>
                {i18n.t("scene.gridConfig")}
              </Divider>
              <Space wrap>
                <Form.Item label="Offset X">
                  <InputNumber
                    value={displayNode.offsetX ?? 0}
                    onChange={(v) => {
                      if (typeof v === "number") applyNodePatch({ offsetX: v }, "Set grid offsetX");
                    }}
                  />
                </Form.Item>
                <Form.Item label="Offset Y">
                  <InputNumber
                    value={displayNode.offsetY ?? 0}
                    onChange={(v) => {
                      if (typeof v === "number") applyNodePatch({ offsetY: v }, "Set grid offsetY");
                    }}
                  />
                </Form.Item>
              </Space>
              <Space wrap>
                <Form.Item label="Cell W">
                  <InputNumber
                    min={1}
                    value={displayNode.cellWidth ?? 32}
                    onChange={(v) => {
                      if (typeof v === "number" && v > 0) {
                        applyNodePatch({ cellWidth: v }, "Set grid cellWidth");
                      }
                    }}
                  />
                </Form.Item>
                <Form.Item label="Cell H">
                  <InputNumber
                    min={1}
                    value={displayNode.cellHeight ?? 32}
                    onChange={(v) => {
                      if (typeof v === "number" && v > 0) {
                        applyNodePatch({ cellHeight: v }, "Set grid cellHeight");
                      }
                    }}
                  />
                </Form.Item>
              </Space>
              <Space wrap>
                <Form.Item label="Cols">
                  <InputNumber
                    min={1}
                    value={displayNode.cols ?? 8}
                    onChange={(v) => {
                      if (typeof v === "number" && v >= 1) {
                        applyNodePatch({ cols: Math.round(v) }, "Set grid cols");
                      }
                    }}
                  />
                </Form.Item>
                <Form.Item label="Rows">
                  <InputNumber
                    min={1}
                    value={displayNode.rows ?? 6}
                    onChange={(v) => {
                      if (typeof v === "number" && v >= 1) {
                        applyNodePatch({ rows: Math.round(v) }, "Set grid rows");
                      }
                    }}
                  />
                </Form.Item>
                {displayNode.type === "CoreSysGridSeq" ? (
                  <Form.Item label="Orientation">
                    <Select
                      style={{ width: 120 }}
                      value={displayNode.orientation ?? "horizontal"}
                      options={[
                        { value: "horizontal", label: "horizontal" },
                        { value: "vertical", label: "vertical" },
                      ]}
                      onChange={(orientation) =>
                        applyNodePatch({ orientation }, "Set grid orientation")
                      }
                    />
                  </Form.Item>
                ) : null}
              </Space>
            </>
          ) : null}

          {displayNode.type === "SoundBasic" ? (
            <>
              <Divider orientation="left" plain>
                Audio
              </Divider>
              <Form.Item label={labelFor("Audio Asset", "assetId")}>
                <Select
                  allowClear
                  value={displayNode.assetId}
                  options={audioOptions}
                  onChange={(assetId) =>
                    applyNodePatch({ assetId: assetId ?? "" }, "Set audio")
                  }
                />
              </Form.Item>
            </>
          ) : null}

          {!isInstanceMode ? (
            <>
              <Divider orientation="left" plain>
                Scripts
              </Divider>
              {(displayNode.scripts ?? []).map((binding, idx) => (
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
            </>
          ) : null}
        </Form>
      ) : null}
    </div>
  );
}
