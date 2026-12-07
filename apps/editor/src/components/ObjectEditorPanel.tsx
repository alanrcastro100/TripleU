import {
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  StarFilled,
  StarOutlined,
  StepForwardOutlined,
} from "@ant-design/icons";
import {
  DEFAULT_AUDIO_BUSES,
  evaluateEasing,
  type AnimPlaybackMode,
  type EasingName,
  type NineSliceConfig,
  type ProjectManifest,
  type SceneDocument,
  type SerializedNode,
  type SoundComplexStateConfig,
  type SoundTransitionMode,
  type SpriteAnimClip,
  type SpritesheetConfig,
  type TweenConfig,
  type TweenLoopMode,
  type TweenProperty,
} from "@tripleu/runtime";
import {
  Button,
  Card,
  Divider,
  Form,
  Input,
  InputNumber,
  List,
  Popconfirm,
  Radio,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography,
} from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createPreviewState,
  parseFramesSpec,
  stepPreviewState,
  type PreviewPlaybackState,
} from "../core/object-editor.js";
import { findSerializedNode } from "../core/scene-commands.js";
import type { EditorI18n } from "../i18n/i18n.js";

const { Text } = Typography;

export interface ObjectEditorPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly scene: SceneDocument;
  readonly assetUrls?: Readonly<Record<string, string>>;
  readonly selectedNodeId: string | null;
  readonly onSelectNode: (nodeId: string | null) => void;
  readonly onUpdateNode: (nodeId: string, patch: Partial<SerializedNode>, label?: string) => void;
  readonly onSetSpritesheet: (nodeId: string, sheet: SpritesheetConfig | null) => void;
  readonly onUpsertClip: (nodeId: string, clip: SpriteAnimClip) => void;
  readonly onDeleteClip: (nodeId: string, clipName: string) => void;
  readonly onSetDefaultClip: (nodeId: string, clipName: string | null) => void;
  readonly onSetNineSlice: (nodeId: string, nineSlice: NineSliceConfig | null) => void;
  readonly onUpsertTween: (nodeId: string, tween: TweenConfig) => void;
  readonly onDeleteTween: (nodeId: string, tweenId: string) => void;
  readonly onUpsertSoundState?: (
    nodeId: string,
    stateName: string,
    config: SoundComplexStateConfig,
  ) => void;
  readonly onDeleteSoundState?: (nodeId: string, stateName: string) => void;
  readonly onSetSoundInitialState?: (nodeId: string, stateName: string | null) => void;
}

const EDITABLE_ENTITY_TYPES = new Set([
  "Entity",
  "EntitySprite",
  "EntityTilingSprite",
  "EntityText",
  "Camera",
  "SoundBasic",
  "SoundComplex",
]);

type TransformCategory =
  | "position"
  | "scale"
  | "skew"
  | "pivot"
  | "anchor"
  | "tilePosition"
  | "rotation"
  | "alpha";

type AxisDirection = "x" | "y";

const TRANSFORM_CATEGORY_OPTIONS: readonly {
  readonly value: TransformCategory;
  readonly label: string;
  readonly hasAxis: boolean;
}[] = [
  { value: "position", label: "Position", hasAxis: true },
  { value: "scale", label: "Scale", hasAxis: true },
  { value: "skew", label: "Skew", hasAxis: true },
  { value: "pivot", label: "Pivot", hasAxis: true },
  { value: "anchor", label: "Anchor", hasAxis: true },
  { value: "tilePosition", label: "Tile Position", hasAxis: true },
  { value: "rotation", label: "Rotation", hasAxis: false },
  { value: "alpha", label: "Alpha", hasAxis: false },
];

function resolveTweenProperty(
  category: TransformCategory,
  axis: AxisDirection,
): TweenProperty {
  switch (category) {
    case "position":
      return axis === "x" ? "x" : "y";
    case "scale":
      return axis === "x" ? "scaleX" : "scaleY";
    case "skew":
      return axis === "x" ? "skewX" : "skewY";
    case "pivot":
      return axis === "x" ? "pivotX" : "pivotY";
    case "anchor":
      return axis === "x" ? "anchorX" : "anchorY";
    case "tilePosition":
      return axis === "x" ? "tilePositionX" : "tilePositionY";
    case "rotation":
      return "rotation";
    case "alpha":
      return "alpha";
  }
}

function splitTweenProperty(property: TweenProperty): {
  readonly category: TransformCategory;
  readonly axis: AxisDirection;
} {
  switch (property) {
    case "x":
      return { category: "position", axis: "x" };
    case "y":
      return { category: "position", axis: "y" };
    case "scaleX":
      return { category: "scale", axis: "x" };
    case "scaleY":
      return { category: "scale", axis: "y" };
    case "skewX":
      return { category: "skew", axis: "x" };
    case "skewY":
      return { category: "skew", axis: "y" };
    case "pivotX":
      return { category: "pivot", axis: "x" };
    case "pivotY":
      return { category: "pivot", axis: "y" };
    case "anchorX":
      return { category: "anchor", axis: "x" };
    case "anchorY":
      return { category: "anchor", axis: "y" };
    case "tilePositionX":
      return { category: "tilePosition", axis: "x" };
    case "tilePositionY":
      return { category: "tilePosition", axis: "y" };
    case "rotation":
      return { category: "rotation", axis: "x" };
    case "alpha":
      return { category: "alpha", axis: "x" };
  }
}

const EASING_OPTIONS: readonly { readonly value: EasingName; readonly label: string }[] = [
  { value: "linear", label: "Linear" },
  { value: "easeIn", label: "Ease In" },
  { value: "easeOut", label: "Ease Out" },
  { value: "easeInOut", label: "Ease In-Out" },
  { value: "quartIn", label: "Quart In" },
  { value: "quartOut", label: "Quart Out" },
  { value: "bounce", label: "Bounce" },
];
const LOOP_MODES: readonly TweenLoopMode[] = ["once", "loop", "pingPong"];
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

function roundDisplay(n: number): number {
  return Math.round(n * 100) / 100;
}

function stripAssetPrefix(key: string): string {
  return key.replace(/^(textures|audio|fonts|scenes|scripts)\./, "");
}

const ANIM_MODES: readonly AnimPlaybackMode[] = ["loop", "reset", "stopAtLast", "reverse"];

function collectEditableNodes(root: SerializedNode, out: SerializedNode[] = []): SerializedNode[] {
  if (EDITABLE_ENTITY_TYPES.has(root.type)) {
    out.push(root);
  }
  if (root.children) {
    for (const c of root.children) {
      collectEditableNodes(c, out);
    }
  }
  return out;
}

function EasingCurvePreview({ easing }: { readonly easing: EasingName }) {
  const pts: string[] = [];
  const samples = 40;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = 8 + t * 104;
    const y = 52 - evaluateEasing(easing, t) * 44;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return (
    <svg width={120} height={60} style={{ border: "1px solid rgba(148,163,184,0.3)", borderRadius: 4 }}>
      <polyline fill="none" stroke="#3b82f6" strokeWidth="2" points={pts.join(" ")} />
    </svg>
  );
}

function SpriteFramePreview({
  imageUrl,
  frameRect,
  frameLabel,
  pixelArt,
}: {
  readonly imageUrl?: string;
  readonly frameRect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  readonly frameLabel: string;
  readonly pixelArt: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!imageUrl) {
      setLoadedImg(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setLoadedImg(img);
    };
    img.onerror = () => {
      if (!cancelled) setLoadedImg(null);
    };
    img.src = imageUrl;
    return () => {
      cancelled = true;
    };
  }, [imageUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    // Subtle dark checkerboard background so transparent sprites are easy to read
    const tile = 10;
    for (let y = 0; y < ch; y += tile) {
      for (let x = 0; x < cw; x += tile) {
        ctx.fillStyle = ((x / tile + y / tile) & 1) === 0 ? "#0f172a" : "#1e293b";
        ctx.fillRect(x, y, tile, tile);
      }
    }

    if (loadedImg && frameRect.w > 0 && frameRect.h > 0) {
      const pad = 12;
      const maxW = cw - pad * 2;
      const maxH = ch - pad * 2;
      const scale = Math.min(maxW / frameRect.w, maxH / frameRect.h);
      const dw = frameRect.w * scale;
      const dh = frameRect.h * scale;
      const dx = (cw - dw) / 2;
      const dy = (ch - dh) / 2;

      ctx.imageSmoothingEnabled = !pixelArt;
      ctx.drawImage(
        loadedImg,
        frameRect.x,
        frameRect.y,
        frameRect.w,
        frameRect.h,
        dx,
        dy,
        dw,
        dh,
      );
      ctx.strokeStyle = "rgba(96,165,250,0.45)";
      ctx.lineWidth = 1;
      ctx.strokeRect(dx, dy, dw, dh);
    } else {
      ctx.fillStyle = "rgba(59,130,246,0.2)";
      ctx.strokeStyle = "#60a5fa";
      ctx.lineWidth = 1.5;
      ctx.fillRect(45, 24, cw - 90, ch - 48);
      ctx.strokeRect(45, 24, cw - 90, ch - 48);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "14px Lato, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(frameLabel, cw / 2, ch / 2 - 8);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "11px Lato, sans-serif";
      ctx.fillText("No texture loaded", cw / 2, ch / 2 + 12);
    }

    // Small frame pill in top-left corner
    ctx.fillStyle = "rgba(15,23,42,0.75)";
    ctx.fillRect(6, 6, 78, 20);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "11px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(frameLabel, 11, 16);
  }, [loadedImg, frameRect, frameLabel, pixelArt]);

  return (
    <canvas
      ref={canvasRef}
      width={240}
      height={140}
      style={{
        display: "block",
        borderRadius: 6,
        border: "1px solid rgba(148,163,184,0.3)",
      }}
    />
  );
}

export function ObjectEditorPanel({
  i18n,
  manifest,
  scene,
  assetUrls,
  selectedNodeId,
  onSelectNode,
  onUpdateNode,
  onSetSpritesheet,
  onUpsertClip,
  onDeleteClip,
  onSetDefaultClip,
  onSetNineSlice,
  onUpsertTween,
  onDeleteTween,
  onUpsertSoundState,
  onDeleteSoundState,
  onSetSoundInitialState,
}: ObjectEditorPanelProps) {
  const editableNodes = useMemo(() => collectEditableNodes(scene.root), [scene]);
  const activeNode = useMemo(() => {
    if (selectedNodeId) {
      const found = findSerializedNode(scene.root, selectedNodeId);
      if (found && EDITABLE_ENTITY_TYPES.has(found.type)) return found;
    }
    return editableNodes[0] ?? null;
  }, [scene, selectedNodeId, editableNodes]);

  const [previewClipName, setPreviewClipName] = useState<string | null>(null);
  const [previewRunning, setPreviewRunning] = useState(false);
  const [previewState, setPreviewState] = useState<PreviewPlaybackState | null>(null);
  const [editingClipName, setEditingClipName] = useState<string | null>(null);
  const [editingTweenId, setEditingTweenId] = useState<string | null>(null);
  const [editingSoundState, setEditingSoundState] = useState<string | null>(null);

  const [soundStateForm] = Form.useForm<{
    stateName: string;
    assetId: string;
    loop: boolean;
    onClipEnd?: string;
    transitionMode: SoundTransitionMode;
    fadeMs: number;
  }>();

  const [clipForm] = Form.useForm<{
    name: string;
    row: number;
    framesCsv: string;
    fps: number;
    mode: AnimPlaybackMode;
  }>();
  const [tweenForm] = Form.useForm<{
    id: string;
    category: TransformCategory;
    axis: AxisDirection;
    from?: number;
    to: number;
    durationSec: number;
    delaySec: number;
    easing: EasingName;
    loop: TweenLoopMode;
  }>();
  const selectedTweenCategory = Form.useWatch("category", tweenForm) ?? "position";
  const categoryHasAxis =
    TRANSFORM_CATEGORY_OPTIONS.find((opt) => opt.value === selectedTweenCategory)?.hasAxis ??
    true;

  const activeClip = useMemo(() => {
    if (!activeNode?.clips || activeNode.clips.length === 0) return null;
    return (
      activeNode.clips.find((c) => c.name === previewClipName) ??
      (activeNode.defaultClip
        ? activeNode.clips.find((c) => c.name === activeNode.defaultClip)
        : undefined) ??
      activeNode.clips[0] ??
      null
    );
  }, [activeNode, previewClipName]);

  useEffect(() => {
    setEditingClipName(null);
    setEditingTweenId(null);
    setEditingSoundState(null);
    if (activeNode?.spritesheet && activeClip) {
      setPreviewState(createPreviewState(activeNode.spritesheet, activeClip));
    } else {
      setPreviewState(null);
      setPreviewRunning(false);
    }
  }, [activeNode?.id, activeNode?.spritesheet, activeClip]);

  useEffect(() => {
    if (!previewRunning || !activeNode?.spritesheet || !activeClip) return;
    const sheet = activeNode.spritesheet;
    const clip = activeClip;
    let rafId = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setPreviewState((prev) =>
        prev ? stepPreviewState(prev, sheet, clip, dt) : createPreviewState(sheet, clip),
      );
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [previewRunning, activeNode?.spritesheet, activeClip]);

  const fontOptions = Object.entries(manifest.assets)
    .filter(([, a]) => a.type === "font" || a.type === "bitmapFont")
    .map(([id, a]) => ({ value: id, label: `${stripAssetPrefix(a.key)} (${a.type})` }));
  const audioAssetOptions = Object.entries(manifest.assets)
    .filter(([, a]) => a.type === "audio")
    .map(([id, a]) => ({ value: id, label: `${stripAssetPrefix(a.key)} (${a.path})` }));
  const busOptions = (manifest.settings.audio?.buses ?? DEFAULT_AUDIO_BUSES).map((b) => ({
    value: b.name,
    label: `${b.name} (${b.id})`,
  }));
  const isSoundNode = activeNode?.type === "SoundBasic" || activeNode?.type === "SoundComplex";

  return (
    <div style={{ padding: 16, height: "100%", overflow: "auto" }}>
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 12 }}>
        <Space>
          <Text strong>{i18n.t("object.title")}</Text>
          <Select
            style={{ width: 290 }}
            placeholder={i18n.t("object.selectNode")}
            value={activeNode?.id}
            options={editableNodes.map((n) => ({
              value: n.id,
              label: (
                <span>
                  <strong>{n.name ?? n.id}</strong>{" "}
                  <Text type="secondary">({n.id})</Text>
                </span>
              ),
            }))}
            onChange={(id) => onSelectNode(id)}
          />
        </Space>
        {activeNode ? <Tag color="blue">{activeNode.type}</Tag> : null}
      </Space>

      {!activeNode ? (
        <Text type="secondary">{i18n.t("object.empty")}</Text>
      ) : (
        <Tabs
          items={[
            ...(activeNode.type === "EntitySprite"
              ? [
                  {
                    key: "spritesheet",
                    label: i18n.t("object.tab.spritesheet"),
                    children: (
                      <Space direction="vertical" size={14} style={{ width: "100%" }}>
                        <Card size="small">
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 12,
                              marginBottom: activeNode.spritesheet ? 14 : 0,
                            }}
                          >
                            <Text strong>{i18n.t("object.enableSpritesheet")}</Text>
                            <Switch
                              checked={Boolean(activeNode.spritesheet)}
                              onChange={(checked) =>
                                onSetSpritesheet(
                                  activeNode.id,
                                  checked
                                    ? { cellWidth: 32, cellHeight: 32, margin: 0, spacing: 0 }
                                    : null,
                                )
                              }
                            />
                          </div>
                          {activeNode.spritesheet ? (
                            <Space wrap>
                              <Form.Item label="Cell W" style={{ marginBottom: 0 }}>
                                <InputNumber
                                  min={1}
                                  value={activeNode.spritesheet.cellWidth}
                                  onChange={(v) => {
                                    if (typeof v === "number" && v > 0 && activeNode.spritesheet) {
                                      onSetSpritesheet(activeNode.id, {
                                        ...activeNode.spritesheet,
                                        cellWidth: v,
                                      });
                                    }
                                  }}
                                />
                              </Form.Item>
                              <Form.Item label="Cell H" style={{ marginBottom: 0 }}>
                                <InputNumber
                                  min={1}
                                  value={activeNode.spritesheet.cellHeight}
                                  onChange={(v) => {
                                    if (typeof v === "number" && v > 0 && activeNode.spritesheet) {
                                      onSetSpritesheet(activeNode.id, {
                                        ...activeNode.spritesheet,
                                        cellHeight: v,
                                      });
                                    }
                                  }}
                                />
                              </Form.Item>
                              <Form.Item label="Margin" style={{ marginBottom: 0 }}>
                                <InputNumber
                                  min={0}
                                  value={activeNode.spritesheet.margin ?? 0}
                                  onChange={(v) => {
                                    if (typeof v === "number" && v >= 0 && activeNode.spritesheet) {
                                      onSetSpritesheet(activeNode.id, {
                                        ...activeNode.spritesheet,
                                        margin: v,
                                      });
                                    }
                                  }}
                                />
                              </Form.Item>
                              <Form.Item label="Spacing" style={{ marginBottom: 0 }}>
                                <InputNumber
                                  min={0}
                                  value={activeNode.spritesheet.spacing ?? 0}
                                  onChange={(v) => {
                                    if (typeof v === "number" && v >= 0 && activeNode.spritesheet) {
                                      onSetSpritesheet(activeNode.id, {
                                        ...activeNode.spritesheet,
                                        spacing: v,
                                      });
                                    }
                                  }}
                                />
                              </Form.Item>
                            </Space>
                          ) : null}
                        </Card>

                        {activeNode.spritesheet ? (
                          <Space align="start" wrap style={{ width: "100%" }}>
                            <Card
                              size="small"
                              title={
                                editingClipName
                                  ? i18n.t("object.saveClip")
                                  : i18n.t("object.addClip")
                              }
                              style={{ minWidth: 380, maxWidth: 620 }}
                            >
                              <Form
                                form={clipForm}
                                layout="vertical"
                                size="small"
                                initialValues={{
                                  name: "idle",
                                  row: 0,
                                  framesCsv: "0,1,2,3",
                                  fps: 8,
                                  mode: "loop",
                                }}
                                onFinish={(vals) => {
                                  const frames = parseFramesSpec(vals.framesCsv);
                                  if (frames.length === 0) return;
                                  const nextName = vals.name.trim();
                                  if (!nextName) return;
                                  if (editingClipName && editingClipName !== nextName) {
                                    const wasDefault = activeNode.defaultClip === editingClipName;
                                    onDeleteClip(activeNode.id, editingClipName);
                                    if (wasDefault) {
                                      onSetDefaultClip(activeNode.id, nextName);
                                    }
                                  }
                                  onUpsertClip(activeNode.id, {
                                    name: nextName,
                                    row: vals.row,
                                    frames,
                                    fps: vals.fps,
                                    mode: vals.mode,
                                  });
                                  setPreviewClipName(nextName);
                                  setEditingClipName(null);
                                  clipForm.resetFields();
                                }}
                              >
                                <Space wrap size={8} align="end">
                                  <Form.Item
                                    name="name"
                                    label={i18n.t("object.clipNameLabel")}
                                    rules={[{ required: true }]}
                                    style={{ marginBottom: 4 }}
                                  >
                                    <Input placeholder="idle" style={{ width: 110 }} />
                                  </Form.Item>
                                  <Form.Item
                                    name="row"
                                    label={i18n.t("object.clipRowLabel")}
                                    style={{ marginBottom: 4 }}
                                  >
                                    <InputNumber min={0} style={{ width: 72 }} />
                                  </Form.Item>
                                  <Form.Item
                                    name="framesCsv"
                                    label={i18n.t("object.clipFramesLabel")}
                                    rules={[{ required: true }]}
                                    style={{ marginBottom: 4 }}
                                  >
                                    <Input placeholder="0-3 or 0,1,2,3" style={{ width: 140 }} />
                                  </Form.Item>
                                  <Form.Item
                                    name="fps"
                                    label="FPS"
                                    style={{ marginBottom: 4 }}
                                  >
                                    <InputNumber min={1} max={120} style={{ width: 72 }} />
                                  </Form.Item>
                                  <Form.Item
                                    name="mode"
                                    label={i18n.t("object.clipModeLabel")}
                                    style={{ marginBottom: 4 }}
                                  >
                                    <Select
                                      style={{ width: 110 }}
                                      options={ANIM_MODES.map((m) => ({ value: m, label: m }))}
                                    />
                                  </Form.Item>
                                  <Form.Item style={{ marginBottom: 4 }}>
                                    <Space size={6}>
                                      <Button
                                        type="primary"
                                        htmlType="submit"
                                        icon={editingClipName ? <SaveOutlined /> : <PlusOutlined />}
                                      >
                                        {editingClipName
                                          ? i18n.t("object.saveClip")
                                          : i18n.t("object.addClip")}
                                      </Button>
                                      {editingClipName ? (
                                        <Button
                                          icon={<CloseOutlined />}
                                          onClick={() => {
                                            setEditingClipName(null);
                                            clipForm.resetFields();
                                          }}
                                        >
                                          {i18n.t("object.cancelEdit")}
                                        </Button>
                                      ) : null}
                                    </Space>
                                  </Form.Item>
                                </Space>
                              </Form>

                              <Divider style={{ margin: "12px 0" }} />

                              <List
                                size="small"
                                dataSource={[...(activeNode.clips ?? [])]}
                                renderItem={(clip) => (
                                  <List.Item
                                    actions={[
                                      <Button
                                        key="edit"
                                        size="small"
                                        icon={<EditOutlined />}
                                        onClick={() => {
                                          setEditingClipName(clip.name);
                                          setPreviewClipName(clip.name);
                                          clipForm.setFieldsValue({
                                            name: clip.name,
                                            row: clip.row,
                                            framesCsv: clip.frames.join(","),
                                            fps: clip.fps,
                                            mode: clip.mode,
                                          });
                                        }}
                                      >
                                        {i18n.t("object.editTween")}
                                      </Button>,
                                      <Button
                                        key="def"
                                        size="small"
                                        type={activeNode.defaultClip === clip.name ? "primary" : "default"}
                                        icon={
                                          activeNode.defaultClip === clip.name ? (
                                            <StarFilled />
                                          ) : (
                                            <StarOutlined />
                                          )
                                        }
                                        onClick={() =>
                                          onSetDefaultClip(
                                            activeNode.id,
                                            activeNode.defaultClip === clip.name ? null : clip.name,
                                          )
                                        }
                                      >
                                        {i18n.t("object.defaultClip")}
                                      </Button>,
                                      <Popconfirm
                                        key="del"
                                        title={i18n.t("object.deleteClipConfirm", {
                                          name: clip.name,
                                        })}
                                        onConfirm={() => {
                                          if (editingClipName === clip.name) {
                                            setEditingClipName(null);
                                            clipForm.resetFields();
                                          }
                                          onDeleteClip(activeNode.id, clip.name);
                                        }}
                                      >
                                        <Button size="small" danger icon={<DeleteOutlined />} />
                                      </Popconfirm>,
                                    ]}
                                  >
                                    <Space
                                      style={{ cursor: "pointer" }}
                                      onClick={() => setPreviewClipName(clip.name)}
                                    >
                                      <Text strong>{clip.name}</Text>
                                      <Tag>{clip.mode}</Tag>
                                      <Text type="secondary">
                                        row {clip.row} · {clip.fps} fps · [{clip.frames.join(",")}]
                                      </Text>
                                    </Space>
                                  </List.Item>
                                )}
                              />
                            </Card>

                            <Card size="small" title={i18n.t("object.preview")} style={{ minWidth: 280 }}>
                              {activeClip && previewState ? (
                                <Space direction="vertical" size={8} style={{ width: "100%" }}>
                                  <Space>
                                    <Tag color="blue">{activeClip.name}</Tag>
                                    <Text code>
                                      rect({previewState.frameRect.x}, {previewState.frameRect.y},{" "}
                                      {previewState.frameRect.w}×{previewState.frameRect.h})
                                    </Text>
                                  </Space>
                                  <SpriteFramePreview
                                    imageUrl={
                                      activeNode.assetId ? assetUrls?.[activeNode.assetId] : undefined
                                    }
                                    frameRect={previewState.frameRect}
                                    frameLabel={`Frame #${activeClip.frames[previewState.frameIndex] ?? 0}`}
                                    pixelArt={manifest.settings.viewport.pixelArt}
                                  />
                                  <Space>
                                    <Button
                                      size="small"
                                      type="primary"
                                      icon={
                                        previewRunning ? (
                                          <PauseCircleOutlined />
                                        ) : (
                                          <PlayCircleOutlined />
                                        )
                                      }
                                      onClick={() => setPreviewRunning((r) => !r)}
                                    >
                                      {previewRunning
                                        ? i18n.t("toolbar.pause")
                                        : i18n.t("toolbar.play")}
                                    </Button>
                                    <Button
                                      size="small"
                                      icon={<StepForwardOutlined />}
                                      onClick={() => {
                                        setPreviewRunning(false);
                                        if (activeNode.spritesheet && activeClip && previewState) {
                                          setPreviewState(
                                            stepPreviewState(
                                              previewState,
                                              activeNode.spritesheet,
                                              activeClip,
                                              1 / activeClip.fps,
                                            ),
                                          );
                                        }
                                      }}
                                    >
                                      {i18n.t("object.stepFrame")}
                                    </Button>
                                    <Button
                                      size="small"
                                      icon={<ReloadOutlined />}
                                      onClick={() => {
                                        if (activeNode.spritesheet && activeClip) {
                                          setPreviewState(
                                            createPreviewState(activeNode.spritesheet, activeClip),
                                          );
                                        }
                                      }}
                                    >
                                      {i18n.t("object.resetPreview")}
                                    </Button>
                                  </Space>
                                </Space>
                              ) : (
                                <Text type="secondary">Add a clip to preview playback.</Text>
                              )}
                            </Card>
                          </Space>
                        ) : null}
                      </Space>
                    ),
                  },
                  {
                    key: "nineSlice",
                    label: i18n.t("object.tab.nineSlice"),
                    children: (
                      <Card size="small">
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 12,
                            marginBottom: activeNode.nineSlice ? 14 : 0,
                          }}
                        >
                          <Text strong>{i18n.t("object.enableNineSlice")}</Text>
                          <Switch
                            checked={Boolean(activeNode.nineSlice)}
                            onChange={(checked) =>
                              onSetNineSlice(
                                activeNode.id,
                                checked
                                  ? { left: 8, right: 8, top: 8, bottom: 8, width: 128, height: 64 }
                                  : null,
                              )
                            }
                          />
                        </div>
                        {activeNode.nineSlice ? (
                          <Space align="start" wrap size={16}>
                            <Space wrap>
                              {(["left", "right", "top", "bottom", "width", "height"] as const).map(
                                (field) => (
                                  <Form.Item key={field} label={field} style={{ marginBottom: 0 }}>
                                    <InputNumber
                                      min={field === "width" || field === "height" ? 1 : 0}
                                      value={activeNode.nineSlice![field]}
                                      onChange={(v) => {
                                        if (typeof v === "number" && activeNode.nineSlice) {
                                          onSetNineSlice(activeNode.id, {
                                            ...activeNode.nineSlice,
                                            [field]: v,
                                          });
                                        }
                                      }}
                                    />
                                  </Form.Item>
                                ),
                              )}
                            </Space>
                            <svg
                              width={180}
                              height={120}
                              style={{
                                background: "#0f172a",
                                borderRadius: 6,
                                border: "1px solid rgba(148,163,184,0.3)",
                              }}
                            >
                              {(() => {
                                const ns = activeNode.nineSlice!;
                                const sx = 140 / Math.max(1, ns.width);
                                const sy = 80 / Math.max(1, ns.height);
                                const x0 = 20;
                                const y0 = 20;
                                const w = 140;
                                const h = 80;
                                const l = Math.min(w * 0.45, ns.left * sx);
                                const r = Math.min(w * 0.45, ns.right * sx);
                                const t = Math.min(h * 0.45, ns.top * sy);
                                const b = Math.min(h * 0.45, ns.bottom * sy);
                                return (
                                  <g>
                                    <rect x={x0} y={y0} width={w} height={h} fill="rgba(96,165,250,0.16)" stroke="#60a5fa" strokeWidth="1.5" />
                                    <line x1={x0 + l} y1={y0} x2={x0 + l} y2={y0 + h} stroke="#f59e0b" strokeDasharray="3 3" />
                                    <line x1={x0 + w - r} y1={y0} x2={x0 + w - r} y2={y0 + h} stroke="#f59e0b" strokeDasharray="3 3" />
                                    <line x1={x0} y1={y0 + t} x2={x0 + w} y2={y0 + t} stroke="#f59e0b" strokeDasharray="3 3" />
                                    <line x1={x0} y1={y0 + h - b} x2={x0 + w} y2={y0 + h - b} stroke="#f59e0b" strokeDasharray="3 3" />
                                  </g>
                                );
                              })()}
                            </svg>
                          </Space>
                        ) : null}
                      </Card>
                    ),
                  },
                ]
              : []),
            ...(activeNode.type === "EntityTilingSprite" || activeNode.type === "EntityText"
              ? [
                  {
                    key: "tilingText",
                    label: i18n.t("object.tab.tilingText"),
                    children:
                      activeNode.type === "EntityTilingSprite" ? (
                        <Card size="small">
                          <Space wrap>
                            {(
                              [
                                ["width", activeNode.width ?? 64],
                                ["height", activeNode.height ?? 64],
                                ["tilePositionX", activeNode.tilePositionX ?? 0],
                                ["tilePositionY", activeNode.tilePositionY ?? 0],
                                ["tileScaleX", activeNode.tileScaleX ?? 1],
                                ["tileScaleY", activeNode.tileScaleY ?? 1],
                                ["tileRotation", activeNode.tileRotation ?? 0],
                              ] as const
                            ).map(([field, val]) => (
                              <Form.Item key={field} label={field} style={{ marginBottom: 0 }}>
                                <InputNumber
                                  step={field.includes("Scale") || field.includes("Rotation") ? 0.1 : 1}
                                  value={val}
                                  onChange={(v) => {
                                    if (typeof v === "number") {
                                      onUpdateNode(activeNode.id, { [field]: v }, `Update ${field}`);
                                    }
                                  }}
                                />
                              </Form.Item>
                            ))}
                          </Space>
                        </Card>
                      ) : (
                        <Card size="small">
                          <Form layout="vertical" size="small">
                            <Form.Item label="Text">
                              <Input
                                value={activeNode.text ?? ""}
                                onChange={(e) =>
                                  onUpdateNode(activeNode.id, { text: e.target.value }, "Update text")
                                }
                              />
                            </Form.Item>
                            <Space wrap>
                              <Form.Item label="Mode">
                                <Select
                                  style={{ width: 120 }}
                                  value={activeNode.mode ?? "standard"}
                                  options={[
                                    { value: "standard", label: "standard" },
                                    { value: "bitmap", label: "bitmap" },
                                  ]}
                                  onChange={(mode) =>
                                    onUpdateNode(activeNode.id, { mode }, "Change text mode")
                                  }
                                />
                              </Form.Item>
                              <Form.Item label="Font Asset">
                                <Select
                                  allowClear
                                  style={{ width: 200 }}
                                  value={activeNode.fontAssetId}
                                  options={fontOptions}
                                  onChange={(fontAssetId) =>
                                    onUpdateNode(
                                      activeNode.id,
                                      { ...(fontAssetId ? { fontAssetId } : {}) },
                                      "Set font asset",
                                    )
                                  }
                                />
                              </Form.Item>
                              <Form.Item label="Font Size">
                                <InputNumber
                                  min={6}
                                  max={256}
                                  value={activeNode.style?.fontSize ?? 16}
                                  onChange={(v) => {
                                    if (typeof v === "number") {
                                      onUpdateNode(
                                        activeNode.id,
                                        {
                                          style: {
                                            fill: activeNode.style?.fill ?? 0xffffff,
                                            ...activeNode.style,
                                            fontSize: v,
                                          },
                                        },
                                        "Set fontSize",
                                      );
                                    }
                                  }}
                                />
                              </Form.Item>
                              <Form.Item label="Align">
                                <Select
                                  style={{ width: 110 }}
                                  value={activeNode.style?.align ?? "left"}
                                  options={[
                                    { value: "left", label: "left" },
                                    { value: "center", label: "center" },
                                    { value: "right", label: "right" },
                                  ]}
                                  onChange={(align) =>
                                    onUpdateNode(
                                      activeNode.id,
                                      {
                                        style: {
                                          fontSize: activeNode.style?.fontSize ?? 16,
                                          fill: activeNode.style?.fill ?? 0xffffff,
                                          ...activeNode.style,
                                          align,
                                        },
                                      },
                                      "Set text align",
                                    )
                                  }
                                />
                              </Form.Item>
                            </Space>
                          </Form>
                        </Card>
                      ),
                  },
                ]
              : []),
            ...(isSoundNode
              ? [
                  {
                    key: "audio",
                    label: i18n.t("object.tab.audio"),
                    children:
                      activeNode.type === "SoundBasic" ? (
                        <Card size="small">
                          <Form layout="vertical" size="small">
                            <Space wrap>
                              <Form.Item label="Bus">
                                <Select
                                  style={{ width: 160 }}
                                  value={activeNode.busId ?? "sfx"}
                                  options={busOptions}
                                  onChange={(busId) =>
                                    onUpdateNode(activeNode.id, { busId }, "Set audio bus")
                                  }
                                />
                              </Form.Item>
                              <Form.Item label="Audio Asset">
                                <Select
                                  allowClear
                                  style={{ width: 240 }}
                                  value={activeNode.assetId}
                                  options={audioAssetOptions}
                                  onChange={(assetId) =>
                                    onUpdateNode(
                                      activeNode.id,
                                      { assetId: assetId ?? "" },
                                      "Set audio asset",
                                    )
                                  }
                                />
                              </Form.Item>
                              <Form.Item label="Volume">
                                <InputNumber
                                  min={0}
                                  max={1}
                                  step={0.1}
                                  value={activeNode.volume ?? 1}
                                  onChange={(v) => {
                                    if (typeof v === "number") {
                                      onUpdateNode(activeNode.id, { volume: v }, "Set volume");
                                    }
                                  }}
                                />
                              </Form.Item>
                              <Form.Item label="Loop">
                                <Switch
                                  checked={Boolean(activeNode.loop)}
                                  onChange={(loop) =>
                                    onUpdateNode(activeNode.id, { loop }, "Toggle loop")
                                  }
                                />
                              </Form.Item>
                              <Form.Item label="Autoplay">
                                <Switch
                                  checked={Boolean(activeNode.autoplay)}
                                  onChange={(autoplay) =>
                                    onUpdateNode(activeNode.id, { autoplay }, "Toggle autoplay")
                                  }
                                />
                              </Form.Item>
                            </Space>
                          </Form>
                        </Card>
                      ) : (
                        <Space direction="vertical" size={12} style={{ width: "100%" }}>
                          <Card size="small">
                            <Space wrap>
                              <Form.Item label="Bus" style={{ marginBottom: 0 }}>
                                <Select
                                  style={{ width: 160 }}
                                  value={activeNode.busId ?? "music"}
                                  options={busOptions}
                                  onChange={(busId) =>
                                    onUpdateNode(activeNode.id, { busId }, "Set audio bus")
                                  }
                                />
                              </Form.Item>
                              <Form.Item label="Volume" style={{ marginBottom: 0 }}>
                                <InputNumber
                                  min={0}
                                  max={1}
                                  step={0.1}
                                  value={activeNode.volume ?? 1}
                                  onChange={(v) => {
                                    if (typeof v === "number") {
                                      onUpdateNode(activeNode.id, { volume: v }, "Set volume");
                                    }
                                  }}
                                />
                              </Form.Item>
                              <Form.Item label="Autoplay" style={{ marginBottom: 0 }}>
                                <Switch
                                  checked={Boolean(activeNode.autoplay)}
                                  onChange={(autoplay) =>
                                    onUpdateNode(activeNode.id, { autoplay }, "Toggle autoplay")
                                  }
                                />
                              </Form.Item>
                              <Form.Item
                                label={i18n.t("object.audio.initialState")}
                                style={{ marginBottom: 0 }}
                              >
                                <Select
                                  allowClear
                                  style={{ width: 150 }}
                                  value={activeNode.initialState}
                                  options={Object.keys(activeNode.states ?? {}).map((name) => ({
                                    value: name,
                                    label: name,
                                  }))}
                                  onChange={(val) =>
                                    onSetSoundInitialState?.(activeNode.id, val ?? null)
                                  }
                                />
                              </Form.Item>
                            </Space>
                          </Card>

                          <Card size="small">
                            <Form
                              form={soundStateForm}
                              layout="inline"
                              initialValues={{
                                stateName: "intro",
                                loop: false,
                                transitionMode: "immediate",
                                fadeMs: 0,
                              }}
                              onFinish={(vals) => {
                                if (!vals.assetId) return;
                                onUpsertSoundState?.(activeNode.id, vals.stateName.trim(), {
                                  assetId: vals.assetId,
                                  loop: Boolean(vals.loop),
                                  ...(vals.onClipEnd ? { onClipEnd: vals.onClipEnd.trim() } : {}),
                                  transitionMode: vals.transitionMode,
                                  fadeMs: vals.fadeMs ?? 0,
                                });
                                setEditingSoundState(null);
                                soundStateForm.resetFields();
                              }}
                            >
                              <Space wrap size={8}>
                                <Form.Item
                                  name="stateName"
                                  rules={[{ required: true }]}
                                  style={{ margin: 0 }}
                                >
                                  <Input
                                    placeholder="State"
                                    disabled={editingSoundState !== null}
                                    style={{ width: 100 }}
                                  />
                                </Form.Item>
                                <Form.Item
                                  name="assetId"
                                  rules={[{ required: true }]}
                                  style={{ margin: 0 }}
                                >
                                  <Select
                                    placeholder="Audio clip"
                                    style={{ width: 180 }}
                                    options={audioAssetOptions}
                                  />
                                </Form.Item>
                                <Form.Item name="onClipEnd" style={{ margin: 0 }}>
                                  <Input placeholder="onClipEnd state" style={{ width: 120 }} />
                                </Form.Item>
                                <Form.Item name="transitionMode" style={{ margin: 0 }}>
                                  <Select
                                    style={{ width: 115 }}
                                    options={[
                                      { value: "immediate", label: "immediate" },
                                      { value: "onClipEnd", label: "onClipEnd" },
                                    ]}
                                  />
                                </Form.Item>
                                <Form.Item name="fadeMs" style={{ margin: 0 }}>
                                  <InputNumber
                                    min={0}
                                    step={50}
                                    addonBefore="Fade ms"
                                    style={{ width: 135 }}
                                  />
                                </Form.Item>
                                <Form.Item name="loop" valuePropName="checked" style={{ margin: 0 }}>
                                  <Switch checkedChildren="Loop" unCheckedChildren="Once" />
                                </Form.Item>
                                <Button
                                  type="primary"
                                  htmlType="submit"
                                  icon={
                                    editingSoundState !== null ? <SaveOutlined /> : <PlusOutlined />
                                  }
                                >
                                  {editingSoundState !== null
                                    ? i18n.t("object.audio.saveState")
                                    : i18n.t("object.audio.addState")}
                                </Button>
                                {editingSoundState !== null ? (
                                  <Button
                                    icon={<CloseOutlined />}
                                    onClick={() => {
                                      setEditingSoundState(null);
                                      soundStateForm.resetFields();
                                    }}
                                  >
                                    {i18n.t("object.cancelEdit")}
                                  </Button>
                                ) : null}
                              </Space>
                            </Form>

                            <Divider style={{ margin: "12px 0" }} />

                            <List
                              size="small"
                              dataSource={Object.entries(activeNode.states ?? {})}
                              renderItem={([name, cfg]) => (
                                <List.Item
                                  actions={[
                                    <Button
                                      key="edit"
                                      size="small"
                                      icon={<EditOutlined />}
                                      onClick={() => {
                                        setEditingSoundState(name);
                                        soundStateForm.setFieldsValue({
                                          stateName: name,
                                          assetId: cfg.assetId,
                                          loop: Boolean(cfg.loop),
                                          ...(cfg.onClipEnd ? { onClipEnd: cfg.onClipEnd } : {}),
                                          transitionMode: cfg.transitionMode ?? "immediate",
                                          fadeMs: cfg.fadeMs ?? 0,
                                        });
                                      }}
                                    >
                                      {i18n.t("object.editTween")}
                                    </Button>,
                                    <Popconfirm
                                      key="del"
                                      title={i18n.t("object.audio.deleteStateConfirm", { name })}
                                      okText={i18n.t("files.delete")}
                                      cancelText={i18n.t("object.cancelEdit")}
                                      okButtonProps={{ danger: true }}
                                      onConfirm={() => onDeleteSoundState?.(activeNode.id, name)}
                                    >
                                      <Button size="small" danger icon={<DeleteOutlined />} />
                                    </Popconfirm>,
                                  ]}
                                >
                                  <Space wrap>
                                    <Text strong>{name}</Text>
                                    {activeNode.initialState === name ? (
                                      <Tag color="blue">{i18n.t("object.audio.initialState")}</Tag>
                                    ) : null}
                                    <Tag>
                                      {manifest.assets[cfg.assetId]?.key ?? cfg.assetId}
                                    </Tag>
                                    {cfg.loop ? <Tag color="green">loop</Tag> : null}
                                    {cfg.onClipEnd ? (
                                      <Tag color="purple">onClipEnd → {cfg.onClipEnd}</Tag>
                                    ) : null}
                                    {cfg.fadeMs ? <Tag>{cfg.fadeMs}ms</Tag> : null}
                                  </Space>
                                </List.Item>
                              )}
                            />
                          </Card>
                        </Space>
                      ),
                  },
                ]
              : []),
            ...(!isSoundNode
              ? [
                  {
                    key: "tweens",
                    label: i18n.t("object.tab.tweens"),
              children: (
                <Card size="small">
                  <Form
                    form={tweenForm}
                    layout="inline"
                    initialValues={{
                      id: "bob",
                      category: "position",
                      axis: "y",
                      to: 120,
                      durationSec: 0.5,
                      delaySec: 0,
                      easing: "easeInOut",
                      loop: "pingPong",
                    }}
                    onFinish={(vals) => {
                      const property = resolveTweenProperty(vals.category, vals.axis);
                      const isRot = property === "rotation";
                      const toVal = isRot ? Number((vals.to * DEG_TO_RAD).toFixed(6)) : vals.to;
                      const fromVal =
                        typeof vals.from === "number"
                          ? isRot
                            ? Number((vals.from * DEG_TO_RAD).toFixed(6))
                            : vals.from
                          : undefined;
                      onUpsertTween(activeNode.id, {
                        id: vals.id.trim(),
                        property,
                        ...(fromVal !== undefined ? { from: fromVal } : {}),
                        to: toVal,
                        durationSec: vals.durationSec,
                        ...(vals.delaySec > 0 ? { delaySec: vals.delaySec } : {}),
                        easing: vals.easing,
                        loop: vals.loop,
                        autoplay: true,
                      });
                      setEditingTweenId(null);
                    }}
                  >
                    <Space wrap size={8}>
                      <Form.Item name="id" rules={[{ required: true }]} style={{ margin: 0 }}>
                        <Input
                          placeholder="Tween ID"
                          disabled={editingTweenId !== null}
                          style={{ width: 95 }}
                        />
                      </Form.Item>
                      <Form.Item name="category" style={{ margin: 0 }}>
                        <Select
                          style={{ width: 125 }}
                          options={TRANSFORM_CATEGORY_OPTIONS.map((opt) => ({
                            value: opt.value,
                            label: opt.label,
                          }))}
                        />
                      </Form.Item>
                      <Form.Item name="axis" style={{ margin: 0 }}>
                        <Radio.Group
                          optionType="button"
                          buttonStyle="solid"
                          disabled={!categoryHasAxis}
                          options={[
                            { value: "x", label: "X" },
                            { value: "y", label: "Y" },
                          ]}
                        />
                      </Form.Item>
                      <Form.Item name="to" style={{ margin: 0 }}>
                        <InputNumber
                          addonBefore={selectedTweenCategory === "rotation" ? "To (°)" : "To"}
                          style={{ width: 112 }}
                        />
                      </Form.Item>
                      <Form.Item name="durationSec" style={{ margin: 0 }}>
                        <InputNumber
                          min={0.01}
                          step={0.1}
                          addonBefore="Dur (s)"
                          style={{ width: 125 }}
                        />
                      </Form.Item>
                      <Form.Item name="delaySec" style={{ margin: 0 }}>
                        <InputNumber
                          min={0}
                          step={0.1}
                          addonBefore="Delay (s)"
                          style={{ width: 135 }}
                        />
                      </Form.Item>
                      <Form.Item name="easing" style={{ margin: 0 }}>
                        <Select style={{ width: 120 }} options={[...EASING_OPTIONS]} />
                      </Form.Item>
                      <Form.Item name="loop" style={{ margin: 0 }}>
                        <Select
                          style={{ width: 105 }}
                          options={LOOP_MODES.map((m) => ({ value: m, label: m }))}
                        />
                      </Form.Item>
                      <Button
                        type="primary"
                        htmlType="submit"
                        icon={editingTweenId !== null ? <SaveOutlined /> : <PlusOutlined />}
                      >
                        {editingTweenId !== null
                          ? i18n.t("object.saveTween")
                          : i18n.t("object.addTween")}
                      </Button>
                      {editingTweenId !== null ? (
                        <Button
                          icon={<CloseOutlined />}
                          onClick={() => {
                            setEditingTweenId(null);
                            tweenForm.resetFields();
                          }}
                        >
                          {i18n.t("object.cancelEdit")}
                        </Button>
                      ) : null}
                    </Space>
                  </Form>

                  <Divider style={{ margin: "12px 0" }} />

                  <List
                    size="small"
                    dataSource={[...(activeNode.tweens ?? [])]}
                    renderItem={(tw) => (
                      <List.Item
                        style={
                          editingTweenId === tw.id
                            ? {
                                background: "rgba(59, 130, 246, 0.1)",
                                borderRadius: 6,
                                paddingInline: 8,
                              }
                            : undefined
                        }
                        actions={[
                          <Button
                            key="edit"
                            size="small"
                            icon={<EditOutlined />}
                            onClick={() => {
                              const { category, axis } = splitTweenProperty(tw.property);
                              const tickRate = manifest.settings.tickRate || 60;
                              const durationSec =
                                tw.durationSec ??
                                (tw.durationTicks !== undefined
                                  ? Number((tw.durationTicks / tickRate).toFixed(3))
                                  : 1);
                              setEditingTweenId(tw.id);
                              const isRot = tw.property === "rotation";
                              tweenForm.setFieldsValue({
                                id: tw.id,
                                category,
                                axis,
                                ...(tw.from !== undefined
                                  ? { from: isRot ? roundDisplay(tw.from * RAD_TO_DEG) : tw.from }
                                  : {}),
                                to: isRot ? roundDisplay(tw.to * RAD_TO_DEG) : tw.to,
                                durationSec,
                                delaySec: tw.delaySec ?? 0,
                                easing: tw.easing ?? "linear",
                                loop: tw.loop ?? "once",
                              });
                            }}
                          >
                            {i18n.t("object.editTween")}
                          </Button>,
                          <Popconfirm
                            key="del"
                            title={i18n.t("object.deleteTweenConfirm", { id: tw.id })}
                            okText={i18n.t("files.delete")}
                            cancelText={i18n.t("object.cancelEdit")}
                            okButtonProps={{ danger: true }}
                            onConfirm={() => {
                              if (editingTweenId === tw.id) {
                                setEditingTweenId(null);
                                tweenForm.resetFields();
                              }
                              onDeleteTween(activeNode.id, tw.id);
                            }}
                          >
                            <Button size="small" danger icon={<DeleteOutlined />} />
                          </Popconfirm>,
                        ]}
                      >
                        <Space>
                          <EasingCurvePreview easing={tw.easing ?? "linear"} />
                          <Space direction="vertical" size={2}>
                            <Space>
                              <Text strong>{tw.id}</Text>
                              <Tag color="blue">{tw.property}</Tag>
                              <Tag>{tw.loop ?? "once"}</Tag>
                            </Space>
                            <Text type="secondary">
                              →{" "}
                              {tw.property === "rotation"
                                ? `${roundDisplay(tw.to * RAD_TO_DEG)}°`
                                : tw.to}{" "}
                              ·{" "}
                              {tw.durationTicks !== undefined
                                ? `${tw.durationTicks} ticks`
                                : `${tw.durationSec ?? 1}s`}
                              {tw.delaySec && tw.delaySec > 0 ? ` (delay ${tw.delaySec}s)` : ""}{" "}
                              · {tw.easing ?? "linear"}
                            </Text>
                          </Space>
                        </Space>
                      </List.Item>
                    )}
                  />
                </Card>
              ),
            },
                ]
              : []),
          ]}
        />
      )}
    </div>
  );
}
