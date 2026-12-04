import {
  BorderOutlined,
  DragOutlined,
  ExpandAltOutlined,
  RotateRightOutlined,
  SelectOutlined,
} from "@ant-design/icons";
import { AssetRenderManager, type ViewportLayout } from "@tripleu/renderer-pixi";
import type { ProjectManifest, SceneDocument, Transform2DData } from "@tripleu/runtime";
import { Button, InputNumber, Space, Switch, Typography } from "antd";
import { Texture } from "pixi.js";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  MISSING_TEXTURE_ASSET_ID,
  projectSceneToSnapshot,
} from "../core/DocumentSnapshotProjector.js";
import { findSerializedNode, snapValue } from "../core/scene-commands.js";
import type { EditorI18n } from "../i18n/i18n.js";
import { ASSET_DRAG_MIME, SCENE_DRAG_MIME } from "./FileManagerPanel.js";

const { Text } = Typography;

export type GizmoMode = "select" | "move" | "rotate" | "scale";

export interface SceneViewportProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly scene: SceneDocument;
  readonly scenes?: Readonly<Record<string, SceneDocument>>;
  readonly selectedNodeId: string | null;
  readonly onSelectNode: (nodeId: string | null) => void;
  readonly onCommitTransform: (nodeId: string, patch: Partial<Transform2DData>) => void;
  readonly onDropAsset: (assetId: string, worldX: number, worldY: number) => void;
  readonly onDropScene?: (sceneId: string, worldX: number, worldY: number) => void;
}

function makeMissingTexture(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ff00ff";
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = "#111111";
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillRect(16, 16, 16, 16);
  return Texture.from(canvas);
}

export function SceneViewport({
  i18n,
  manifest,
  scene,
  scenes,
  selectedNodeId,
  onSelectNode,
  onCommitTransform,
  onDropAsset,
  onDropScene,
}: SceneViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<AssetRenderManager | null>(null);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>("move");
  const [showGrid, setShowGrid] = useState(true);
  const [gridSnap, setGridSnap] = useState(false);
  const [gridSize, setGridSize] = useState(32);
  const [layout, setLayout] = useState<ViewportLayout | null>(null);
  const [dragOrigin, setDragOrigin] = useState<{
    startX: number;
    startY: number;
    nodeX: number;
    nodeY: number;
  } | null>(null);

  const projected = useMemo(
    () => projectSceneToSnapshot({ manifest, scene, ...(scenes ? { scenes } : {}) }),
    [manifest, scene, scenes],
  );

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let disposed = false;

    const renderer = new AssetRenderManager({
      container: el,
      viewport: manifest.settings.viewport,
      backgroundColor: 0x0f172a,
    });
    rendererRef.current = renderer;

    const syncResize = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        const nextLayout = renderer.resize(el.clientWidth, el.clientHeight);
        setLayout(nextLayout);
      }
    };

    void renderer.init().then(() => {
      if (disposed) {
        renderer.dispose();
        return;
      }
      renderer.registerTexture(MISSING_TEXTURE_ASSET_ID, makeMissingTexture());
      syncResize();
      renderer.render(null, projected.snapshot, 1);
    });

    const resizeObserver = new ResizeObserver(syncResize);
    resizeObserver.observe(el);

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [manifest.settings.viewport]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    try {
      renderer.render(null, projected.snapshot, 1);
    } catch {
      // Renderer may still be initializing
    }
  }, [projected]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!selectedNodeId || gizmoMode !== "move" || !rendererRef.current) return;
    const node = findSerializedNode(scene.root, selectedNodeId);
    if (!node) return;
    const pt = rendererRef.current.clientToViewport(e.clientX, e.clientY);
    const tf =
      node.type === "SceneInstance"
        ? node.overrides?.root?.transform
        : node.transform;
    setDragOrigin({
      startX: pt.x,
      startY: pt.y,
      nodeX: tf?.x ?? 0,
      nodeY: tf?.y ?? 0,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOrigin || !selectedNodeId || !rendererRef.current) {
      setDragOrigin(null);
      return;
    }
    const pt = rendererRef.current.clientToViewport(e.clientX, e.clientY);
    let nextX = dragOrigin.nodeX + (pt.x - dragOrigin.startX);
    let nextY = dragOrigin.nodeY + (pt.y - dragOrigin.startY);
    if (gridSnap) {
      nextX = snapValue(nextX, gridSize);
      nextY = snapValue(nextY, gridSize);
    }
    if (nextX !== dragOrigin.nodeX || nextY !== dragOrigin.nodeY) {
      onCommitTransform(selectedNodeId, { x: nextX, y: nextY });
    }
    setDragOrigin(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!rendererRef.current) return;

    const rawScene = e.dataTransfer.getData(SCENE_DRAG_MIME);
    if (rawScene && onDropScene) {
      try {
        const parsed = JSON.parse(rawScene) as { sceneId?: string };
        if (parsed.sceneId) {
          const pt = rendererRef.current.clientToViewport(e.clientX, e.clientY);
          const x = gridSnap ? snapValue(pt.x, gridSize) : pt.x;
          const y = gridSnap ? snapValue(pt.y, gridSize) : pt.y;
          onDropScene(parsed.sceneId, x, y);
        }
      } catch {
        // Ignore malformed scene drop payload
      }
      return;
    }

    const raw = e.dataTransfer.getData(ASSET_DRAG_MIME);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { assetId?: string; assetType?: string };
      if (parsed.assetId && parsed.assetType === "texture") {
        const pt = rendererRef.current.clientToViewport(e.clientX, e.clientY);
        const x = gridSnap ? snapValue(pt.x, gridSize) : pt.x;
        const y = gridSnap ? snapValue(pt.y, gridSize) : pt.y;
        onDropAsset(parsed.assetId, x, y);
      }
    } catch {
      // Ignore malformed drop payload
    }
  };

  // Compute selected node overlay position in canvas CSS coordinates
  const selectedItem = selectedNodeId
    ? projected.snapshot.items.find((i) => i.entityId === selectedNodeId)
    : undefined;
  const vp = manifest.settings.viewport;
  const cam = projected.snapshot.camera;

  const worldToCanvas = (wx: number, wy: number) => {
    if (!layout) return { x: 0, y: 0 };
    const vx = (wx - cam.x) * cam.zoom + vp.width * 0.5;
    const vy = (wy - cam.y) * cam.zoom + vp.height * 0.5;
    return {
      x: layout.offsetX + vx * layout.scaleX,
      y: layout.offsetY + vy * layout.scaleY,
    };
  };

  const selectedScreenPos =
    selectedItem && layout
      ? selectedItem.space === "screen"
        ? {
            x: layout.offsetX + selectedItem.x * layout.scaleX,
            y: layout.offsetY + selectedItem.y * layout.scaleY,
          }
        : worldToCanvas(selectedItem.x, selectedItem.y)
      : null;

  const gizmoIcons: Record<GizmoMode, React.ReactNode> = {
    select: <SelectOutlined />,
    move: <DragOutlined />,
    rotate: <RotateRightOutlined />,
    scale: <ExpandAltOutlined />,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <Space
        wrap
        style={{
          padding: "8px 12px",
          borderBottom: "1px solid rgba(148,163,184,0.25)",
          justifyContent: "space-between",
        }}
      >
        <Space size={6}>
          {(["select", "move", "rotate", "scale"] as const).map((mode) => (
            <Button
              key={mode}
              icon={gizmoIcons[mode]}
              type={gizmoMode === mode ? "primary" : "default"}
              onClick={() => setGizmoMode(mode)}
            >
              {i18n.t(`scene.gizmo.${mode}`)}
            </Button>
          ))}
        </Space>
        <Space size={10}>
          <Space size={4}>
            <BorderOutlined />
            <Text>{i18n.t("scene.showGrid")}</Text>
            <Switch checked={showGrid} onChange={setShowGrid} />
          </Space>
          <Space size={4}>
            <Text>{i18n.t("scene.gridSnap")}</Text>
            <Switch checked={gridSnap} onChange={setGridSnap} />
          </Space>
          <InputNumber
            min={4}
            max={256}
            value={gridSize}
            style={{ width: 72 }}
            onChange={(v) => {
              if (typeof v === "number") setGridSize(v);
            }}
          />
          {selectedNodeId ? (
            <Button onClick={() => onSelectNode(null)}>×</Button>
          ) : null}
        </Space>
      </Space>

      <div
        ref={mountRef}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        style={{ flex: 1, position: "relative", overflow: "hidden", cursor: "crosshair" }}
      >
        {layout ? (
          <svg
            width={layout.canvasWidth}
            height={layout.canvasHeight}
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              zIndex: 2,
            }}
          >
            {showGrid && gridSize * layout.scaleX >= 6 ? (
              <defs>
                <pattern
                  id="tripleu-editor-grid"
                  width={gridSize * layout.scaleX}
                  height={gridSize * layout.scaleY}
                  patternUnits="userSpaceOnUse"
                  x={layout.offsetX}
                  y={layout.offsetY}
                >
                  <path
                    d={`M ${gridSize * layout.scaleX} 0 L 0 0 0 ${gridSize * layout.scaleY}`}
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.2)"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
            ) : null}

            {/* Grid fill inside logical viewport */}
            {showGrid && gridSize * layout.scaleX >= 6 ? (
              <rect
                x={layout.offsetX}
                y={layout.offsetY}
                width={vp.width * layout.scaleX}
                height={vp.height * layout.scaleY}
                fill="url(#tripleu-editor-grid)"
              />
            ) : null}

            {/* Logical viewport boundary frame */}
            <rect
              x={layout.offsetX}
              y={layout.offsetY}
              width={vp.width * layout.scaleX}
              height={vp.height * layout.scaleY}
              fill="none"
              stroke="rgba(96, 165, 250, 0.65)"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />
            <text
              x={layout.offsetX + 8}
              y={layout.offsetY + 18}
              fill="rgba(148, 163, 184, 0.85)"
              fontSize="12"
              fontFamily="Lato, sans-serif"
            >
              {vp.width} × {vp.height} ({vp.scaleMode})
            </text>

            {/* Selection gizmo indicator */}
            {selectedScreenPos ? (
              <g transform={`translate(${selectedScreenPos.x}, ${selectedScreenPos.y})`}>
                <rect
                  x={-22}
                  y={-22}
                  width={44}
                  height={44}
                  fill="rgba(96, 165, 250, 0.12)"
                  stroke="#60a5fa"
                  strokeWidth="1.5"
                />
                <line x1={0} y1={0} x2={34} y2={0} stroke="#f87171" strokeWidth="2" />
                <line x1={0} y1={0} x2={0} y2={34} stroke="#4ade80" strokeWidth="2" />
                <circle cx={0} cy={0} r={4} fill="#60a5fa" />
              </g>
            ) : null}
          </svg>
        ) : null}
      </div>
    </div>
  );
}
