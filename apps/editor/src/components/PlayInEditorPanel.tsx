import {
  CaretRightOutlined,
  PauseOutlined,
  ReloadOutlined,
  StepForwardOutlined,
  StopOutlined,
} from "@ant-design/icons";
import { WebAudioBackend } from "@tripleu/audio-webaudio";
import { AssetRenderManager } from "@tripleu/renderer-pixi";
import type { ProjectManifest, SceneDocument, ScriptConstructor } from "@tripleu/runtime";
import { Alert, Button, Space, Typography } from "antd";
import { ImageSource, Texture } from "pixi.js";
import { useEffect, useRef, useState } from "react";
import {
  PlaySession,
  resolvePlayPhysicsAdapter,
  type PlayConsoleEntry,
} from "../core/PlaySession.js";
import type { EditorI18n } from "../i18n/i18n.js";

const { Text } = Typography;

export interface PlayInEditorPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  readonly entrySceneId: string;
  readonly scripts: Readonly<Record<string, ScriptConstructor>>;
  readonly assetUrls?: Readonly<Record<string, string>>;
  readonly scriptsStale: boolean;
  readonly onStop: () => void;
  readonly onRestart: () => void;
}

export function PlayInEditorPanel({
  i18n,
  manifest,
  scenes,
  entrySceneId,
  scripts,
  assetUrls,
  scriptsStale,
  onStop,
  onRestart,
}: PlayInEditorPanelProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<PlaySession | null>(null);
  const [paused, setPaused] = useState(false);
  const [consoleLines, setConsoleLines] = useState<readonly PlayConsoleEntry[]>([]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let rafId = 0;
    let disposed = false;

    const entryRootEditor = scenes[entrySceneId]?.root.editor;
    const rawHex =
      typeof entryRootEditor?.backgroundHex === "string"
        ? entryRootEditor.backgroundHex
        : "#0d1117";
    const parsedBg = Number.parseInt(rawHex.replace(/^#/, ""), 16);
    const bgColor = Number.isFinite(parsedBg) ? parsedBg : 0x0d1117;
    const bgAlpha =
      typeof entryRootEditor?.backgroundAlpha === "number"
        ? entryRootEditor.backgroundAlpha
        : 1;

    const renderer = new AssetRenderManager({
      container: el,
      viewport: manifest.settings.viewport,
      backgroundColor: bgColor,
      backgroundAlpha: bgAlpha,
    });
    const audioBackend = new WebAudioBackend({
      buses: manifest.settings.audio?.buses,
    });

    const loadedTextures: Texture[] = [];
    const onKeyDown = (e: KeyboardEvent) => sessionRef.current?.engine.input.pushKeyDown(e.code);
    const onKeyUp = (e: KeyboardEvent) => sessionRef.current?.engine.input.pushKeyUp(e.code);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    void Promise.all([renderer.init(), resolvePlayPhysicsAdapter(manifest)]).then(
      async ([, physicsAdapter]) => {
        if (disposed) {
          physicsAdapter.dispose();
          renderer.dispose();
          audioBackend.dispose();
          return;
        }

        if (assetUrls) {
          for (const [assetId, url] of Object.entries(assetUrls)) {
            const entry = manifest.assets[assetId];
            if (!entry || entry.type !== "texture") continue;
            await new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                if (!disposed) {
                  const tex = new Texture({ source: new ImageSource({ resource: img }) });
                  loadedTextures.push(tex);
                  renderer.registerTexture(assetId, tex);
                }
                resolve();
              };
              img.onerror = () => resolve();
              img.src = url;
            });
          }
          if (disposed) {
            physicsAdapter.dispose();
            renderer.dispose();
            audioBackend.dispose();
            return;
          }
        }

        const session = new PlaySession({
          manifest,
          scenes,
          entrySceneId,
          scripts,
          audioBackend,
          physicsAdapter,
          onSnapshot: (prev, curr, alpha) => {
            try {
              renderer.render(prev, curr, alpha);
            } catch {
              // Ignore missing textures during play preview
            }
          },
          onConsole: (entry) => {
            setConsoleLines((prev) => [...prev.slice(-199), entry]);
          },
          onError: () => {
            setPaused(true);
          },
        });
        sessionRef.current = session;
        session.stepSingleTick();

        let last = performance.now();
        const tickLoop = (now: number) => {
          if (disposed) return;
          const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
          last = now;
          session.advanceFrame(dt);
          rafId = requestAnimationFrame(tickLoop);
        };
        rafId = requestAnimationFrame(tickLoop);
      },
    );

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      sessionRef.current?.dispose();
      for (const tex of loadedTextures) {
        tex.destroy(true);
      }
      loadedTextures.length = 0;
      renderer.dispose();
      sessionRef.current = null;
    };
  }, [manifest, scenes, entrySceneId, scripts]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {scriptsStale ? (
        <Alert
          type="warning"
          banner
          message={i18n.t("play.scriptsUpdatedBanner")}
          action={
            <Button size="small" type="primary" icon={<ReloadOutlined />} onClick={onRestart}>
              {i18n.t("toolbar.restart")}
            </Button>
          }
        />
      ) : null}

      <Space
        style={{
          padding: "6px 12px",
          borderBottom: "1px solid rgba(148,163,184,0.2)",
        }}
      >
        <Button size="small" danger icon={<StopOutlined />} onClick={onStop}>
          {i18n.t("toolbar.stop")}
        </Button>
        <Button size="small" icon={<ReloadOutlined />} onClick={onRestart}>
          {i18n.t("toolbar.restart")}
        </Button>
        <Button
          size="small"
          icon={paused ? <CaretRightOutlined /> : <PauseOutlined />}
          onClick={() => {
            if (!sessionRef.current) return;
            if (paused) {
              sessionRef.current.resume();
              setPaused(false);
            } else {
              sessionRef.current.pause();
              setPaused(true);
            }
          }}
        >
          {paused ? i18n.t("toolbar.resume") : i18n.t("toolbar.pause")}
        </Button>
        <Button
          size="small"
          icon={<StepForwardOutlined />}
          onClick={() => {
            sessionRef.current?.pause();
            setPaused(true);
            sessionRef.current?.stepSingleTick();
          }}
        >
          {i18n.t("toolbar.step")}
        </Button>
      </Space>

      <div ref={mountRef} style={{ flex: 1, position: "relative", overflow: "hidden" }} />

      <div
        style={{
          height: 140,
          overflow: "auto",
          padding: "8px 12px",
          borderTop: "1px solid rgba(148,163,184,0.2)",
          fontFamily: "monospace",
          fontSize: 12,
        }}
      >
        <Text strong>{i18n.t("play.console")}</Text>
        {consoleLines.map((line, i) => (
          <div key={i} style={{ color: line.level === "error" ? "#f87171" : undefined }}>
            [t={line.tick}] {line.message}
          </div>
        ))}
      </div>
    </div>
  );
}
