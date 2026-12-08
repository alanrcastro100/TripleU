import {
  DragOutlined,
  ExpandAltOutlined,
  ReloadOutlined,
  RotateRightOutlined,
  SelectOutlined,
} from "@ant-design/icons";
import { AssetRenderManager, type ViewportLayout } from "@tripleu/renderer-pixi";
import type {
  ProjectManifest,
  RenderItem,
  SceneDocument,
  SerializedNode,
  Transform2DData,
} from "@tripleu/runtime";
import { Button, Dropdown, InputNumber, Space, Switch, Typography } from "antd";
import { CanvasSource, ImageSource, Texture } from "pixi.js";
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
  readonly assetUrls?: Readonly<Record<string, string>>;
  readonly visible?: boolean;
  readonly paused?: boolean;
  readonly selectedNodeId: string | null;
  readonly gizmoMode?: GizmoMode;
  readonly onChangeGizmoMode?: (mode: GizmoMode) => void;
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
  return new Texture({ source: new CanvasSource({ resource: canvas }) });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function applyLiveTransformPatch(
  node: SerializedNode,
  targetId: string,
  patch: Partial<Transform2DData>,
): SerializedNode {
  if (node.id === targetId) {
    if (node.type === "SceneInstance") {
      return {
        ...node,
        overrides: {
          ...(node.overrides ?? {}),
          root: {
            ...(node.overrides?.root ?? {}),
            transform: { ...(node.overrides?.root?.transform ?? {}), ...patch },
          },
        },
      };
    }
    return { ...node, transform: { ...(node.transform ?? {}), ...patch } };
  }
  if (!node.children) return node;
  return {
    ...node,
    children: node.children.map((c) => applyLiveTransformPatch(c, targetId, patch)),
  };
}

interface SpritelessMarker {
  readonly id: string;
  readonly name: string;
  readonly type: "Camera" | "SoundBasic" | "SoundComplex";
  readonly x: number;
  readonly y: number;
}

interface GridOverlaySpec {
  readonly id: string;
  readonly name: string;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly cols: number;
  readonly rows: number;
}

function collectEditorOverlays(
  node: SerializedNode,
  parentX = 0,
  parentY = 0,
  markers: SpritelessMarker[] = [],
  grids: GridOverlaySpec[] = [],
): { markers: SpritelessMarker[]; grids: GridOverlaySpec[] } {
  const lx = node.transform?.x ?? 0;
  const ly = node.transform?.y ?? 0;
  const wx = parentX + lx;
  const wy = parentY + ly;

  if (
    node.type === "Camera" ||
    node.type === "SoundBasic" ||
    node.type === "SoundComplex"
  ) {
    markers.push({
      id: node.id,
      name: node.name ?? node.id,
      type: node.type,
      x: wx,
      y: wy,
    });
  } else if (node.type === "CoreSysGrid" || node.type === "CoreSysGridSeq") {
    grids.push({
      id: node.id,
      name: node.name ?? node.id,
      offsetX: node.offsetX ?? 0,
      offsetY: node.offsetY ?? 0,
      cellWidth: Math.max(1, node.cellWidth ?? 32),
      cellHeight: Math.max(1, node.cellHeight ?? 32),
      cols: Math.max(1, node.cols ?? 8),
      rows: Math.max(1, node.rows ?? 6),
    });
  }

  if (node.children) {
    for (const c of node.children) {
      collectEditorOverlays(c, wx, wy, markers, grids);
    }
  }
  return { markers, grids };
}

function getItemBaseDimensions(
  item: RenderItem,
  assetDims: ReadonlyMap<string, { readonly w: number; readonly h: number }>,
): { readonly w: number; readonly h: number } {
  if (item.kind === "tilingSprite") {
    return { w: item.width, h: item.height };
  }
  if (item.kind === "text") {
    const approxW = Math.max(32, item.text.length * item.style.fontSize * 0.6);
    const approxH = Math.max(20, item.style.fontSize * 1.3);
    return { w: approxW, h: approxH };
  }
  if (item.nineSlice) {
    return { w: item.nineSlice.width, h: item.nineSlice.height };
  }
  if (item.anim) {
    return { w: item.anim.frameRect.w, h: item.anim.frameRect.h };
  }
  const dims = assetDims.get(item.assetId);
  return dims ?? { w: 32, h: 32 };
}

type DragState =
  | {
      readonly kind: "pan";
      readonly startClientX: number;
      readonly startClientY: number;
      readonly startCamX: number;
      readonly startCamY: number;
    }
  | {
      readonly kind: "move";
      readonly nodeId: string;
      readonly startWorldX: number;
      readonly startWorldY: number;
      readonly nodeX: number;
      readonly nodeY: number;
    }
  | {
      readonly kind: "rotate";
      readonly nodeId: string;
      readonly centerWorldX: number;
      readonly centerWorldY: number;
      readonly startAngle: number;
      readonly startRot: number;
    }
  | {
      readonly kind: "scale";
      readonly nodeId: string;
      readonly centerWorldX: number;
      readonly centerWorldY: number;
      readonly nodeRot: number;
      readonly startDist: number;
      readonly startLocalX: number;
      readonly startLocalY: number;
      readonly startScaleX: number;
      readonly startScaleY: number;
    };

export function SceneViewport({
  i18n,
  manifest,
  scene,
  scenes,
  assetUrls,
  visible = true,
  paused = false,
  selectedNodeId,
  gizmoMode: controlledGizmoMode,
  onChangeGizmoMode,
  onSelectNode,
  onCommitTransform,
  onDropAsset,
  onDropScene,
}: SceneViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<AssetRenderManager | null>(null);
  const [rendererReady, setRendererReady] = useState(false);
  const [internalGizmoMode, setInternalGizmoMode] = useState<GizmoMode>("move");
  const gizmoMode = controlledGizmoMode ?? internalGizmoMode;
  const setGizmoMode = (mode: GizmoMode) => {
    setInternalGizmoMode(mode);
    onChangeGizmoMode?.(mode);
  };

  const [showGrid, setShowGrid] = useState(true);
  const [gridSnap, setGridSnap] = useState(false);
  const [gridSize, setGridSize] = useState(32);
  const [layout, setLayout] = useState<ViewportLayout | null>(null);
  const [editorCamera, setEditorCamera] = useState<{ x: number; y: number; zoom: number }>(() => ({
    x: manifest.settings.viewport.width * 0.5,
    y: manifest.settings.viewport.height * 0.5,
    zoom: 1,
  }));
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [livePreview, setLivePreview] = useState<{
    readonly nodeId: string;
    readonly patch: Partial<Transform2DData>;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string | null>(null);
  const [assetDimsVersion, setAssetDimsVersion] = useState(0);

  const effectiveScene = useMemo(() => {
    if (!livePreview) return scene;
    return {
      ...scene,
      root: applyLiveTransformPatch(scene.root, livePreview.nodeId, livePreview.patch),
    };
  }, [scene, livePreview]);

  const projected = useMemo(
    () =>
      projectSceneToSnapshot({
        manifest,
        scene: effectiveScene,
        ...(scenes ? { scenes } : {}),
        editorCamera,
      }),
    [manifest, effectiveScene, scenes, editorCamera],
  );

  const { markers: spritelessMarkers, grids: gridOverlays } = useMemo(
    () => collectEditorOverlays(effectiveScene.root),
    [effectiveScene],
  );

  // Scene editor background color (always opaque in-editor per user preference)
  const sceneBgColor = useMemo(() => {
    const rawHex =
      typeof scene.root.editor?.backgroundHex === "string"
        ? scene.root.editor.backgroundHex
        : "#0f172a";
    const parsed = Number.parseInt(rawHex.replace(/^#/, ""), 16);
    return Number.isFinite(parsed) ? parsed : 0x0f172a;
  }, [scene.root.editor]);

  // Keep a ref to the latest projected snapshot so async loads & resize callbacks paint fresh state
  const projectedRef = useRef(projected);
  projectedRef.current = projected;
  const loadedUrlByAssetRef = useRef<
    Map<string, { url: string; tex: Texture; w: number; h: number }>
  >(new Map());
  const missingTexRef = useRef<Texture | null>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el || paused) {
      setRendererReady(false);
      return;
    }
    let disposed = false;
    setRendererReady(false);

    const renderer = new AssetRenderManager({
      container: el,
      viewport: manifest.settings.viewport,
      backgroundColor: sceneBgColor,
      backgroundAlpha: 1,
    });
    rendererRef.current = renderer;

    const syncResize = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        const nextLayout = renderer.resize(el.clientWidth, el.clientHeight);
        setLayout(nextLayout);
        try {
          renderer.render(null, projectedRef.current.snapshot, 1);
        } catch {
          // Renderer may still be initializing
        }
      }
    };

    void renderer.init().then(() => {
      if (disposed) {
        renderer.dispose();
        return;
      }
      if (!missingTexRef.current) {
        missingTexRef.current = makeMissingTexture();
      }
      renderer.registerTexture(MISSING_TEXTURE_ASSET_ID, missingTexRef.current);
      syncResize();
      setRendererReady(true);
    });

    const resizeObserver = new ResizeObserver(syncResize);
    resizeObserver.observe(el);

    const onContextRestored = () => {
      syncResize();
    };
    el.addEventListener("webglcontextrestored", onContextRestored, true);

    return () => {
      disposed = true;
      setRendererReady(false);
      resizeObserver.disconnect();
      el.removeEventListener("webglcontextrestored", onContextRestored, true);
      for (const { tex } of loadedUrlByAssetRef.current.values()) {
        tex.destroy(true);
      }
      loadedUrlByAssetRef.current.clear();
      if (missingTexRef.current) {
        missingTexRef.current.destroy(true);
        missingTexRef.current = null;
      }
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [manifest.settings.viewport, paused]);

  // Force resize + repaint whenever viewport becomes visible again (e.g. stopping Play-in-Editor or switching tabs)
  useEffect(() => {
    if (!visible || !rendererReady) return;
    const el = mountRef.current;
    const renderer = rendererRef.current;
    if (!el || !renderer) return;

    const repaint = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        const nextLayout = renderer.resize(el.clientWidth, el.clientHeight);
        setLayout(nextLayout);
      }
      try {
        renderer.render(null, projectedRef.current.snapshot, 1);
      } catch {
        // Ignore transient errors
      }
    };

    repaint();
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      repaint();
      raf2 = window.requestAnimationFrame(repaint);
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [visible, rendererReady]);

  // Update editor background color live when changed in Scene Inspector
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!rendererReady || !renderer) return;
    renderer.setBackground(sceneBgColor, 1);
    try {
      renderer.render(null, projectedRef.current.snapshot, 1);
    } catch {
      // Ignore transient errors
    }
  }, [rendererReady, sceneBgColor]);

  // Clean up loaded textures when renderer resets/unmounts
  useEffect(() => {
    if (!rendererReady) {
      for (const { tex } of loadedUrlByAssetRef.current.values()) {
        tex.destroy(true);
      }
      loadedUrlByAssetRef.current.clear();
      if (missingTexRef.current) {
        missingTexRef.current.destroy(true);
        missingTexRef.current = null;
      }
    }
  }, [rendererReady]);

  // Register all imported textures whenever renderer becomes ready or assetUrls change.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!rendererReady || !renderer) return;
    let cancelled = false;

    if (!missingTexRef.current) {
      missingTexRef.current = makeMissingTexture();
    }
    renderer.registerTexture(MISSING_TEXTURE_ASSET_ID, missingTexRef.current);

    for (const [assetId, entry] of Object.entries(manifest.assets)) {
      if (entry.type === "texture" && !loadedUrlByAssetRef.current.has(assetId)) {
        renderer.registerTexture(assetId, missingTexRef.current);
      }
    }

    const loadTextures = async () => {
      let dimsChanged = false;
      if (assetUrls) {
        for (const [assetId, url] of Object.entries(assetUrls)) {
          const entry = manifest.assets[assetId];
          if (!entry || entry.type !== "texture") continue;
          const existing = loadedUrlByAssetRef.current.get(assetId);
          if (existing && existing.url === url) {
            renderer.registerTexture(assetId, existing.tex);
            continue;
          }
          await new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = () => {
              if (!cancelled && rendererRef.current === renderer) {
                if (existing) existing.tex.destroy(true);
                const tex = new Texture({ source: new ImageSource({ resource: img }) });
                loadedUrlByAssetRef.current.set(assetId, {
                  url,
                  tex,
                  w: img.naturalWidth || 32,
                  h: img.naturalHeight || 32,
                });
                renderer.registerTexture(assetId, tex);
                dimsChanged = true;
              }
              resolve();
            };
            img.onerror = () => resolve();
            img.src = url;
          });
        }
      }
      if (!cancelled && rendererRef.current === renderer) {
        if (dimsChanged) setAssetDimsVersion((v) => v + 1);
        try {
          renderer.render(null, projectedRef.current.snapshot, 1);
        } catch (err) {
          console.warn("SceneViewport render error:", err);
        }
      }
    };

    void loadTextures();
    return () => {
      cancelled = true;
    };
  }, [rendererReady, assetUrls, manifest.assets]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!rendererReady || !renderer) return;
    try {
      renderer.render(null, projected.snapshot, 1);
    } catch (err) {
      console.warn("SceneViewport render error:", err);
    }
  }, [rendererReady, projected]);

  const assetDimsMap = useMemo(() => {
    const map = new Map<string, { w: number; h: number }>();
    for (const [id, rec] of loadedUrlByAssetRef.current) {
      map.set(id, { w: rec.w, h: rec.h });
    }
    return map;
  }, [assetDimsVersion, assetUrls]);

  const vp = manifest.settings.viewport;
  const cam = projected.snapshot.camera;

  const clientToWorld = (clientX: number, clientY: number) => {
    const renderer = rendererRef.current;
    if (!renderer) return { x: 0, y: 0 };
    const pt = renderer.clientToViewport(clientX, clientY);
    return {
      x: (pt.x - vp.width * 0.5) / cam.zoom + cam.x,
      y: (pt.y - vp.height * 0.5) / cam.zoom + cam.y,
    };
  };

  const worldToCanvas = (wx: number, wy: number) => {
    if (!layout) return { x: 0, y: 0 };
    const vx = (wx - cam.x) * cam.zoom + vp.width * 0.5;
    const vy = (wy - cam.y) * cam.zoom + vp.height * 0.5;
    return {
      x: layout.offsetX + vx * layout.scaleX,
      y: layout.offsetY + vy * layout.scaleY,
    };
  };

  const resetCamera = () => {
    setEditorCamera({
      x: vp.width * 0.5,
      y: vp.height * 0.5,
      zoom: 1,
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    setEditorCamera((prev) => ({
      ...prev,
      zoom: round2(Math.min(4, Math.max(0.25, prev.zoom * factor))),
    }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (contextMenu) setContextMenu(null);
    if (!rendererRef.current) return;

    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      setDragState({
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCamX: editorCamera.x,
        startCamY: editorCamera.y,
      });
      return;
    }
    if (e.button !== 0) return;

    const worldPt = clientToWorld(e.clientX, e.clientY);

    if (gizmoMode === "select") {
      // Hit-test rendered items using their real rotated bounding box
      let pickedId: string | null = null;
      for (let i = projected.snapshot.items.length - 1; i >= 0; i--) {
        const item = projected.snapshot.items[i]!;
        const { w, h } = getItemBaseDimensions(item, assetDimsMap);
        const bw = Math.max(16, w * Math.abs(item.scaleX));
        const bh = Math.max(16, h * Math.abs(item.scaleY));
        const dx = worldPt.x - item.x;
        const dy = worldPt.y - item.y;
        const cos = Math.cos(-item.rotation);
        const sin = Math.sin(-item.rotation);
        const localX = dx * cos - dy * sin;
        const localY = dx * sin + dy * cos;
        const minX = -bw * item.anchorX;
        const minY = -bh * item.anchorY;
        if (
          localX >= minX &&
          localX <= minX + bw &&
          localY >= minY &&
          localY <= minY + bh
        ) {
          pickedId = item.entityId.includes("/") ? item.entityId.split("/")[0]! : item.entityId;
          break;
        }
      }
      if (!pickedId) {
        for (const m of spritelessMarkers) {
          if (Math.hypot(worldPt.x - m.x, worldPt.y - m.y) <= 24 / cam.zoom) {
            pickedId = m.id;
            break;
          }
        }
      }
      onSelectNode(pickedId);
      return;
    }

    if (!selectedNodeId) return;
    const node = findSerializedNode(scene.root, selectedNodeId);
    if (!node) return;
    const tf = node.type === "SceneInstance" ? node.overrides?.root?.transform : node.transform;
    const nodeX = tf?.x ?? 0;
    const nodeY = tf?.y ?? 0;

    if (gizmoMode === "move") {
      setDragState({
        kind: "move",
        nodeId: selectedNodeId,
        startWorldX: worldPt.x,
        startWorldY: worldPt.y,
        nodeX,
        nodeY,
      });
    } else if (gizmoMode === "rotate") {
      const startAngle = Math.atan2(worldPt.y - nodeY, worldPt.x - nodeX);
      setDragState({
        kind: "rotate",
        nodeId: selectedNodeId,
        centerWorldX: nodeX,
        centerWorldY: nodeY,
        startAngle,
        startRot: tf?.rotation ?? 0,
      });
    } else if (gizmoMode === "scale") {
      if (node.type === "Camera") return;
      const nodeRot = tf?.rotation ?? 0;
      const dx = worldPt.x - nodeX;
      const dy = worldPt.y - nodeY;
      const cos = Math.cos(-nodeRot);
      const sin = Math.sin(-nodeRot);
      const startLocalX = dx * cos - dy * sin;
      const startLocalY = dx * sin + dy * cos;
      const startDist = Math.max(8, Math.hypot(dx, dy));
      setDragState({
        kind: "scale",
        nodeId: selectedNodeId,
        centerWorldX: nodeX,
        centerWorldY: nodeY,
        nodeRot,
        startDist,
        startLocalX,
        startLocalY,
        startScaleX: tf?.scaleX ?? 1,
        startScaleY: tf?.scaleY ?? 1,
      });
    }
  };

  const hitTestNodeAtWorld = (worldPt: { readonly x: number; readonly y: number }): string | null => {
    for (let i = projected.snapshot.items.length - 1; i >= 0; i--) {
      const item = projected.snapshot.items[i]!;
      const { w, h } = getItemBaseDimensions(item, assetDimsMap);
      const bw = Math.max(16, w * Math.abs(item.scaleX));
      const bh = Math.max(16, h * Math.abs(item.scaleY));
      const dx = worldPt.x - item.x;
      const dy = worldPt.y - item.y;
      const cos = Math.cos(-item.rotation);
      const sin = Math.sin(-item.rotation);
      const localX = dx * cos - dy * sin;
      const localY = dx * sin + dy * cos;
      const minX = -bw * item.anchorX;
      const minY = -bh * item.anchorY;
      if (
        localX >= minX &&
        localX <= minX + bw &&
        localY >= minY &&
        localY <= minY + bh
      ) {
        return item.entityId.includes("/") ? item.entityId.split("/")[0]! : item.entityId;
      }
    }
    for (const m of spritelessMarkers) {
      if (Math.hypot(worldPt.x - m.x, worldPt.y - m.y) <= 24 / cam.zoom) {
        return m.id;
      }
    }
    return null;
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!rendererRef.current || !selectedNodeId) return;
    const worldPt = clientToWorld(e.clientX, e.clientY);
    const hitId = hitTestNodeAtWorld(worldPt);
    if (hitId === selectedNodeId) {
      const order: readonly GizmoMode[] = ["select", "move", "rotate", "scale"];
      const next = order[(order.indexOf(gizmoMode) + 1) % order.length]!;
      setGizmoMode(next);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) {
      if (gizmoMode === "scale" && selectedBox && mountRef.current) {
        const rect = mountRef.current.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const rad = (selectedBox.rotDeg * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const corners = [
          { lx: selectedBox.rectX, ly: selectedBox.rectY },
          { lx: selectedBox.rectX + selectedBox.w, ly: selectedBox.rectY },
          { lx: selectedBox.rectX, ly: selectedBox.rectY + selectedBox.h },
          { lx: selectedBox.rectX + selectedBox.w, ly: selectedBox.rectY + selectedBox.h },
        ];
        let matchedCursor: string | null = null;
        for (const c of corners) {
          const cx = selectedBox.x + (c.lx * cos - c.ly * sin);
          const cy = selectedBox.y + (c.lx * sin + c.ly * cos);
          if (Math.hypot(px - cx, py - cy) <= 10) {
            const angleDeg =
              (((Math.atan2(cy - selectedBox.y, cx - selectedBox.x) * 180) / Math.PI) % 180 +
                180) %
              180;
            if (angleDeg < 22.5 || angleDeg >= 157.5) {
              matchedCursor = "ew-resize";
            } else if (angleDeg < 67.5) {
              matchedCursor = "nwse-resize";
            } else if (angleDeg < 112.5) {
              matchedCursor = "ns-resize";
            } else {
              matchedCursor = "nesw-resize";
            }
            break;
          }
        }
        if (matchedCursor !== hoverCursor) setHoverCursor(matchedCursor);
      } else if (hoverCursor !== null) {
        setHoverCursor(null);
      }
      return;
    }
    if (!layout) return;

    if (dragState.kind === "pan") {
      const dx = (e.clientX - dragState.startClientX) / (layout.scaleX * editorCamera.zoom);
      const dy = (e.clientY - dragState.startClientY) / (layout.scaleY * editorCamera.zoom);
      setEditorCamera((prev) => ({
        ...prev,
        x: round2(dragState.startCamX - dx),
        y: round2(dragState.startCamY - dy),
      }));
      return;
    }

    const worldPt = clientToWorld(e.clientX, e.clientY);

    if (dragState.kind === "move") {
      let nextX = dragState.nodeX + (worldPt.x - dragState.startWorldX);
      let nextY = dragState.nodeY + (worldPt.y - dragState.startWorldY);
      if (gridSnap) {
        nextX = snapValue(nextX, gridSize);
        nextY = snapValue(nextY, gridSize);
      }
      setLivePreview({
        nodeId: dragState.nodeId,
        patch: { x: round2(nextX), y: round2(nextY) },
      });
    } else if (dragState.kind === "rotate") {
      const curAngle = Math.atan2(
        worldPt.y - dragState.centerWorldY,
        worldPt.x - dragState.centerWorldX,
      );
      let nextRot = dragState.startRot + (curAngle - dragState.startAngle);
      if (e.ctrlKey || e.metaKey) {
        const deg = (nextRot * 180) / Math.PI;
        const snappedDeg = Math.round(deg / 5) * 5;
        nextRot = (snappedDeg * Math.PI) / 180;
      }
      setLivePreview({
        nodeId: dragState.nodeId,
        patch: { rotation: Number(nextRot.toFixed(4)) },
      });
    } else if (dragState.kind === "scale") {
      const dx = worldPt.x - dragState.centerWorldX;
      const dy = worldPt.y - dragState.centerWorldY;
      let nextScaleX: number;
      let nextScaleY: number;

      if (e.shiftKey) {
        // Shift held: lock width & height equally using radial distance from center
        const curDist = Math.hypot(dx, dy);
        const ratio = curDist / dragState.startDist;
        nextScaleX = Math.max(0.05, dragState.startScaleX * ratio);
        nextScaleY = Math.max(0.05, dragState.startScaleY * ratio);
      } else {
        // Default: independent width & height radial scaling in the node's local rotated space
        const cos = Math.cos(-dragState.nodeRot);
        const sin = Math.sin(-dragState.nodeRot);
        const curLocalX = dx * cos - dy * sin;
        const curLocalY = dx * sin + dy * cos;
        const startAbsX = Math.abs(dragState.startLocalX);
        const startAbsY = Math.abs(dragState.startLocalY);
        const curAbsX = Math.abs(curLocalX);
        const curAbsY = Math.abs(curLocalY);
        const baseX = Math.max(12, startAbsX);
        const baseY = Math.max(12, startAbsY);
        const ratioX = Math.max(0.05, (baseX + (curAbsX - startAbsX)) / baseX);
        const ratioY = Math.max(0.05, (baseY + (curAbsY - startAbsY)) / baseY);
        nextScaleX = Math.max(0.05, dragState.startScaleX * ratioX);
        nextScaleY = Math.max(0.05, dragState.startScaleY * ratioY);
      }

      if (e.ctrlKey || e.metaKey) {
        nextScaleX = Math.max(0.1, Math.round(nextScaleX * 10) / 10);
        nextScaleY = Math.max(0.1, Math.round(nextScaleY * 10) / 10);
      }

      setLivePreview({
        nodeId: dragState.nodeId,
        patch: {
          scaleX: round2(nextScaleX),
          scaleY: round2(nextScaleY),
        },
      });
    }
  };

  const handlePointerUp = () => {
    if (dragState && dragState.kind !== "pan" && livePreview) {
      onCommitTransform(livePreview.nodeId, livePreview.patch);
    }
    setDragState(null);
    setLivePreview(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!rendererRef.current) return;

    const worldPt = clientToWorld(e.clientX, e.clientY);
    const x = round2(gridSnap ? snapValue(worldPt.x, gridSize) : worldPt.x);
    const y = round2(gridSnap ? snapValue(worldPt.y, gridSize) : worldPt.y);

    const rawScene = e.dataTransfer.getData(SCENE_DRAG_MIME);
    if (rawScene && onDropScene) {
      try {
        const parsed = JSON.parse(rawScene) as { sceneId?: string };
        if (parsed.sceneId) {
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
        onDropAsset(parsed.assetId, x, y);
      }
    } catch {
      // Ignore malformed drop payload
    }
  };

  const selectedItem = selectedNodeId
    ? projected.snapshot.items.find((i) => i.entityId === selectedNodeId)
    : undefined;
  const selectedMarker = selectedNodeId
    ? spritelessMarkers.find((m) => m.id === selectedNodeId)
    : undefined;

  const selectedBox = useMemo(() => {
    if (!layout) return null;
    if (selectedItem) {
      const zoomFactor = selectedItem.space === "screen" ? 1 : cam.zoom;
      const pos =
        selectedItem.space === "screen"
          ? {
              x: layout.offsetX + selectedItem.x * layout.scaleX,
              y: layout.offsetY + selectedItem.y * layout.scaleY,
            }
          : worldToCanvas(selectedItem.x, selectedItem.y);
      const base = getItemBaseDimensions(selectedItem, assetDimsMap);
      const w = Math.max(12, base.w * Math.abs(selectedItem.scaleX) * layout.scaleX * zoomFactor);
      const h = Math.max(12, base.h * Math.abs(selectedItem.scaleY) * layout.scaleY * zoomFactor);
      return {
        x: pos.x,
        y: pos.y,
        w,
        h,
        rectX: -w * selectedItem.anchorX,
        rectY: -h * selectedItem.anchorY,
        rotDeg: (selectedItem.rotation * 180) / Math.PI,
      };
    }
    if (selectedMarker) {
      const pos = worldToCanvas(selectedMarker.x, selectedMarker.y);
      return { x: pos.x, y: pos.y, w: 36, h: 36, rectX: -18, rectY: -18, rotDeg: 0 };
    }
    return null;
  }, [layout, selectedItem, selectedMarker, assetDimsMap, cam]);

  const gizmoIcons: Record<GizmoMode, React.ReactNode> = {
    select: <SelectOutlined />,
    move: <DragOutlined />,
    rotate: <RotateRightOutlined />,
    scale: <ExpandAltOutlined />,
  };

  const vpOriginCanvas = worldToCanvas(0, 0);
  const vpWidthCanvas = layout ? vp.width * layout.scaleX * cam.zoom : 0;
  const vpHeightCanvas = layout ? vp.height * layout.scaleY * cam.zoom : 0;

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
        <Space size={12}>
          <Space size={6}>
            <Text>{i18n.t("scene.showGrid")}</Text>
            <Switch checked={showGrid} onChange={setShowGrid} />
          </Space>
          <Space size={6}>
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
          <Button size="small" icon={<ReloadOutlined />} onClick={resetCamera}>
            {Math.round(editorCamera.zoom * 100)}%
          </Button>
        </Space>
      </Space>

      <div
        ref={mountRef}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setHoverCursor(null);
          handlePointerUp();
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setContextMenu({ x: e.clientX, y: e.clientY });
        }}
        style={{
          flex: 1,
          position: "relative",
          overflow: "hidden",
          cursor:
            dragState?.kind === "pan"
              ? "grabbing"
              : hoverCursor
                ? hoverCursor
                : gizmoMode === "select"
                  ? "default"
                  : "crosshair",
        }}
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
            {showGrid && gridSize * layout.scaleX * cam.zoom >= 6 ? (
              <defs>
                <pattern
                  id="tripleu-editor-grid"
                  width={gridSize * layout.scaleX * cam.zoom}
                  height={gridSize * layout.scaleY * cam.zoom}
                  patternUnits="userSpaceOnUse"
                  x={vpOriginCanvas.x}
                  y={vpOriginCanvas.y}
                >
                  <path
                    d={`M ${gridSize * layout.scaleX * cam.zoom} 0 L 0 0 0 ${gridSize * layout.scaleY * cam.zoom}`}
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.2)"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
            ) : null}

            {showGrid && gridSize * layout.scaleX * cam.zoom >= 6 ? (
              <rect
                x={vpOriginCanvas.x}
                y={vpOriginCanvas.y}
                width={vpWidthCanvas}
                height={vpHeightCanvas}
                fill="url(#tripleu-editor-grid)"
              />
            ) : null}

            {/* CoreSysGrid / CoreSysGridSeq visual overlays */}
            {gridOverlays.map((g) => {
              const origin = worldToCanvas(g.offsetX, g.offsetY);
              const cw = g.cellWidth * layout.scaleX * cam.zoom;
              const ch = g.cellHeight * layout.scaleY * cam.zoom;
              const totalW = cw * g.cols;
              const totalH = ch * g.rows;
              const isSelected = selectedNodeId === g.id;
              const stroke = isSelected ? "#22d3ee" : "rgba(34, 211, 238, 0.45)";
              const vLines: React.ReactNode[] = [];
              for (let c = 1; c < g.cols; c++) {
                vLines.push(
                  <line
                    key={`v-${c}`}
                    x1={origin.x + c * cw}
                    y1={origin.y}
                    x2={origin.x + c * cw}
                    y2={origin.y + totalH}
                    stroke={stroke}
                    strokeWidth="1"
                  />,
                );
              }
              const hLines: React.ReactNode[] = [];
              for (let r = 1; r < g.rows; r++) {
                hLines.push(
                  <line
                    key={`h-${r}`}
                    x1={origin.x}
                    y1={origin.y + r * ch}
                    x2={origin.x + totalW}
                    y2={origin.y + r * ch}
                    stroke={stroke}
                    strokeWidth="1"
                  />,
                );
              }
              return (
                <g key={g.id}>
                  <rect
                    x={origin.x}
                    y={origin.y}
                    width={totalW}
                    height={totalH}
                    fill={isSelected ? "rgba(34, 211, 238, 0.08)" : "none"}
                    stroke={stroke}
                    strokeWidth={isSelected ? 2 : 1.25}
                  />
                  {vLines}
                  {hLines}
                  <text
                    x={origin.x + 4}
                    y={origin.y - 4}
                    fill={stroke}
                    fontSize="11"
                    fontFamily="Lato, sans-serif"
                  >
                    {g.name} ({g.cols}×{g.rows})
                  </text>
                </g>
              );
            })}

            {/* Logical viewport boundary frame */}
            <rect
              x={vpOriginCanvas.x}
              y={vpOriginCanvas.y}
              width={vpWidthCanvas}
              height={vpHeightCanvas}
              fill="none"
              stroke="rgba(96, 165, 250, 0.65)"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />
            <text
              x={vpOriginCanvas.x + 8}
              y={vpOriginCanvas.y + 18}
              fill="rgba(148, 163, 184, 0.85)"
              fontSize="12"
              fontFamily="Lato, sans-serif"
            >
              {vp.width} × {vp.height} ({vp.scaleMode})
            </text>

            {/* Default editor visuals for spriteless Camera / Sound nodes */}
            {spritelessMarkers.map((m) => {
              const pos = worldToCanvas(m.x, m.y);
              const isCam = m.type === "Camera";
              const accent = isCam ? "#38bdf8" : "#a855f7";
              return (
                <g key={m.id} transform={`translate(${pos.x}, ${pos.y})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={14}
                    fill="rgba(15, 23, 42, 0.85)"
                    stroke={accent}
                    strokeWidth={selectedNodeId === m.id ? 2.5 : 1.5}
                  />
                  <text
                    x={0}
                    y={4}
                    textAnchor="middle"
                    fill={accent}
                    fontSize="10"
                    fontWeight="bold"
                    fontFamily="Lato, sans-serif"
                  >
                    {isCam ? "CAM" : "SND"}
                  </text>
                  <text
                    x={0}
                    y={26}
                    textAnchor="middle"
                    fill="rgba(226, 232, 240, 0.9)"
                    fontSize="10"
                    fontFamily="Lato, sans-serif"
                  >
                    {m.name}
                  </text>
                </g>
              );
            })}

            {/* Dynamic rotated bounding box matching actual asset size & zoom */}
            {selectedBox ? (
              <g
                transform={`translate(${selectedBox.x}, ${selectedBox.y}) rotate(${selectedBox.rotDeg})`}
              >
                <rect
                  x={selectedBox.rectX}
                  y={selectedBox.rectY}
                  width={selectedBox.w}
                  height={selectedBox.h}
                  fill="rgba(96, 165, 250, 0.1)"
                  stroke="#60a5fa"
                  strokeWidth="1.5"
                />
                {gizmoMode === "rotate" ? (
                  <circle
                    cx={0}
                    cy={0}
                    r={Math.max(24, Math.hypot(selectedBox.w, selectedBox.h) * 0.55)}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2"
                    strokeDasharray="5 3"
                  />
                ) : gizmoMode === "scale" ? (
                  <>
                    <rect x={selectedBox.rectX - 4} y={selectedBox.rectY - 4} width={8} height={8} fill="#4ade80" />
                    <rect
                      x={selectedBox.rectX + selectedBox.w - 4}
                      y={selectedBox.rectY - 4}
                      width={8}
                      height={8}
                      fill="#4ade80"
                    />
                    <rect
                      x={selectedBox.rectX - 4}
                      y={selectedBox.rectY + selectedBox.h - 4}
                      width={8}
                      height={8}
                      fill="#4ade80"
                    />
                    <rect
                      x={selectedBox.rectX + selectedBox.w - 4}
                      y={selectedBox.rectY + selectedBox.h - 4}
                      width={8}
                      height={8}
                      fill="#4ade80"
                    />
                  </>
                ) : (
                  <>
                    <line x1={0} y1={0} x2={34} y2={0} stroke="#f87171" strokeWidth="2" />
                    <line x1={0} y1={0} x2={0} y2={34} stroke="#4ade80" strokeWidth="2" />
                  </>
                )}
                <circle cx={0} cy={0} r={4} fill="#60a5fa" />
              </g>
            ) : null}
          </svg>
        ) : null}

        {contextMenu ? (
          <Dropdown
            open
            menu={{
              items: [
                ...(["select", "move", "rotate", "scale"] as const).map((mode) => ({
                  key: mode,
                  icon: gizmoIcons[mode],
                  label: i18n.t(`scene.gizmo.${mode}`),
                  onClick: () => {
                    setGizmoMode(mode);
                    setContextMenu(null);
                  },
                })),
                { type: "divider" as const },
                {
                  key: "resetView",
                  icon: <ReloadOutlined />,
                  label: i18n.t("scene.resetView"),
                  onClick: () => {
                    resetCamera();
                    setContextMenu(null);
                  },
                },
                {
                  key: "unselect",
                  label: i18n.t("scene.unselect"),
                  onClick: () => {
                    onSelectNode(null);
                    setContextMenu(null);
                  },
                },
              ],
            }}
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
      </div>
    </div>
  );
}
