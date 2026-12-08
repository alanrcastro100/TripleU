import { Modal, Tabs, Typography } from "antd";
import type { EditorI18n } from "../i18n/i18n.js";

const { Title, Paragraph, Text } = Typography;

export interface DocsModalProps {
  readonly open: boolean;
  readonly i18n: EditorI18n;
  readonly onClose: () => void;
}

export function DocsModal({ open, i18n, onClose }: DocsModalProps) {
  return (
    <Modal
      open={open}
      title={i18n.t("docs.title")}
      onCancel={onClose}
      footer={null}
      width={720}
      transitionName=""
      maskTransitionName=""
    >
      <Tabs
        items={[
          {
            key: "overview",
            label: i18n.t("docs.tab.overview"),
            children: (
              <div>
                <Title level={5}>TripleU v1.0 — Fixed-Step 2D Engine</Title>
                <Paragraph>
                  TripleU separates deterministic headless simulation (<Text code>@tripleu/runtime</Text>)
                  from PixiJS v8 rendering (<Text code>@tripleu/renderer-pixi</Text>), Web Audio
                  (<Text code>@tripleu/audio-webaudio</Text>), and optional Rapier 2D physics
                  (<Text code>@tripleu/physics-rapier</Text>).
                </Paragraph>
                <Paragraph>
                  All schemas (<Text code>.u3proj</Text>, <Text code>.u3scene.json</Text>) are
                  frozen at <Text code>formatVersion: 1</Text>. Scenes are composable subtrees that
                  work both as full levels and as reusable <Text code>SceneInstance</Text> prefabs
                  with per-instance overrides.
                </Paragraph>
                <Paragraph>
                  Export directly from the top bar to <Text strong>Web Bundle</Text> (
                  <Text code>dist/web/</Text>), <Text strong>Desktop Installer (Tauri v2)</Text>, or{" "}
                  <Text strong>Steam-Ready Portable Folder</Text>.
                </Paragraph>
              </div>
            ),
          },
          {
            key: "editor",
            label: i18n.t("docs.tab.editor"),
            children: (
              <div>
                <Title level={5}>Scene & Object Editor Guide</Title>
                <Paragraph>
                  • <Text strong>Viewport Pan / Zoom:</Text> Scroll wheel to zoom, Middle-Click or
                  Alt+Drag to pan.
                </Paragraph>
                <Paragraph>
                  • <Text strong>Transform Gizmos:</Text> Press <Text code>Q/W/E/R</Text> (customizable
                  in Settings → Shortcuts) or <Text strong>double-click</Text> the selected node to
                  cycle tools. Hold <Text code>Shift</Text> while scaling to lock width & height
                  equally; hold <Text code>Ctrl</Text> for stepped transforms (5° rotation, 0.1 scale).
                </Paragraph>
                <Paragraph>
                  • <Text strong>Delete Nodes:</Text> Drag any node to the red zone at the bottom of
                  the Hierarchy panel, or right-click a node for quick actions.
                </Paragraph>
                <Paragraph>
                  • <Text strong>Spritesheet Clips:</Text> Enter comma-separated column indices (
                  <Text code>0,1,2,3</Text>) or inclusive ranges (<Text code>0-3</Text>,{" "}
                  <Text code>3-0</Text>).
                </Paragraph>
                <Paragraph>
                  • <Text strong>Custom Icons & Logo:</Text> Drop <Text code>.svg</Text> or{" "}
                  <Text code>.png</Text> files into <Text code>apps/editor/src/assets/icons/</Text>{" "}
                  for custom icons, or <Text code>apps/editor/src/assets/logo.(svg|png)</Text> for
                  the Welcome watermark.
                </Paragraph>
              </div>
            ),
          },
          {
            key: "scripting",
            label: i18n.t("docs.tab.scripting"),
            children: (
              <div>
                <Title level={5}>Deterministic Scripting API</Title>
                <Paragraph>
                  Scripts extend <Text code>Script&lt;TNode&gt;</Text> and implement{" "}
                  <Text code>onAttach(ctx)</Text>, <Text code>onReady(ctx)</Text>,{" "}
                  <Text code>onTick(dt, ctx)</Text>, and <Text code>onDetach(ctx)</Text>.
                </Paragraph>
                <Paragraph>
                  • <Text strong>Determinism:</Text> Always use <Text code>ctx.rng()</Text>{" "}
                  (mulberry32), <Text code>ctx.timers</Text>, and fixed <Text code>dt</Text> — never
                  call <Text code>Math.random()</Text>, <Text code>Date.now()</Text>, or{" "}
                  <Text code>setTimeout()</Text>.
                </Paragraph>
                <Paragraph>
                  • <Text strong>Context APIs:</Text> <Text code>ctx.input</Text>,{" "}
                  <Text code>ctx.events</Text>, <Text code>ctx.timers</Text>,{" "}
                  <Text code>ctx.audio</Text> (including <Text code>transition()</Text> for{" "}
                  <Text code>SoundComplex</Text>), <Text code>ctx.physics</Text>,{" "}
                  <Text code>ctx.scenes.instantiate()</Text>, <Text code>ctx.storage</Text>, and{" "}
                  <Text code>ctx.platform</Text>.
                </Paragraph>
              </div>
            ),
          },
        ]}
      />
    </Modal>
  );
}
