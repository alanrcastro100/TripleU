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
      width={680}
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
                <Title level={5}>TripleU Fixed-Step 2D Engine</Title>
                <Paragraph>
                  TripleU separates deterministic headless simulation (<Text code>@tripleu/runtime</Text>)
                  from PixiJS v8 rendering (<Text code>@tripleu/renderer-pixi</Text>), Web Audio
                  (<Text code>@tripleu/audio-webaudio</Text>), and optional Rapier 2D physics
                  (<Text code>@tripleu/physics-rapier</Text>).
                </Paragraph>
                <Paragraph>
                  All scenes (<Text code>.u3scene.json</Text>) are composable subtrees that can be
                  loaded as full levels or instanced inside other scenes with per-instance overrides.
                </Paragraph>
              </div>
            ),
          },
          {
            key: "editor",
            label: i18n.t("docs.tab.editor"),
            children: (
              <div>
                <Title level={5}>Scene & Object Editor Tips</Title>
                <Paragraph>
                  • <Text strong>Viewport Pan / Zoom:</Text> Scroll wheel to zoom, Middle-Click or
                  Alt+Drag to pan.
                </Paragraph>
                <Paragraph>
                  • <Text strong>Delete Nodes:</Text> Drag any node to the red zone at the bottom of
                  the Hierarchy panel, or right-click a node for quick actions.
                </Paragraph>
                <Paragraph>
                  • <Text strong>Custom Icons:</Text> Drop <Text code>.svg</Text> or{" "}
                  <Text code>.png</Text> files into <Text code>apps/editor/src/assets/icons/</Text>{" "}
                  to override built-in icons automatically.
                </Paragraph>
              </div>
            ),
          },
          {
            key: "scripting",
            label: i18n.t("docs.tab.scripting"),
            children: (
              <div>
                <Title level={5}>Deterministic Scripting</Title>
                <Paragraph>
                  Scripts extend <Text code>Script&lt;TNode&gt;</Text> and implement{" "}
                  <Text code>onAttach</Text>, <Text code>onReady</Text>, <Text code>onTick(dt, ctx)</Text>,
                  and <Text code>onDetach</Text>.
                </Paragraph>
                <Paragraph>
                  Use <Text code>ctx.rng()</Text>, <Text code>ctx.timers</Text>,{" "}
                  <Text code>ctx.events</Text>, <Text code>ctx.input</Text>,{" "}
                  <Text code>ctx.audio</Text>, and <Text code>ctx.scenes.instantiate()</Text> — never
                  call <Text code>Math.random()</Text> or <Text code>Date.now()</Text>.
                </Paragraph>
              </div>
            ),
          },
        ]}
      />
    </Modal>
  );
}
