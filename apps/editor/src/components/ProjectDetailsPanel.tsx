import {
  DEFAULT_AUDIO_BUSES,
  type AudioBusConfig,
  type ProjectManifest,
} from "@tripleu/runtime";
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Typography,
} from "antd";
import type { EditorI18n } from "../i18n/i18n.js";

const { Title, Text } = Typography;

export interface ProjectDetailsPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly onUpdateManifest: (next: ProjectManifest, label: string) => void;
}

export function ProjectDetailsPanel({
  i18n,
  manifest,
  onUpdateManifest,
}: ProjectDetailsPanelProps) {
  const buses = manifest.settings.audio?.buses ?? DEFAULT_AUDIO_BUSES;

  const updateSettings = (
    patch: Partial<ProjectManifest["settings"]>,
    label: string,
  ) => {
    onUpdateManifest(
      {
        ...manifest,
        settings: {
          ...manifest.settings,
          ...patch,
        },
      },
      label,
    );
  };

  const updateBus = (index: number, patch: Partial<AudioBusConfig>) => {
    const nextBuses = buses.map((b, i) => (i === index ? { ...b, ...patch } : b));
    updateSettings({ audio: { buses: nextBuses } }, "Update audio bus");
  };

  return (
    <div style={{ maxWidth: 960, padding: 24 }}>
      <Title level={3} style={{ marginTop: 0 }}>
        {i18n.t("project.title")}
      </Title>

      <Space direction="vertical" size="large" style={{ width: "100%" }}>
        <Card>
          <Form layout="vertical">
            <Form.Item label={i18n.t("project.name")}>
              <Input
                value={manifest.name}
                onChange={(e) =>
                  onUpdateManifest({ ...manifest, name: e.target.value }, "Rename project")
                }
              />
            </Form.Item>

            <Space wrap size="large">
              <Form.Item label={i18n.t("project.tickRate")}>
                <InputNumber
                  min={15}
                  max={240}
                  value={manifest.settings.tickRate}
                  onChange={(v) => {
                    if (typeof v === "number") updateSettings({ tickRate: v }, "Update tickRate");
                  }}
                />
              </Form.Item>
              <Form.Item label={i18n.t("project.maxCatchUp")}>
                <InputNumber
                  min={1}
                  max={60}
                  value={manifest.settings.maxCatchUpTicks}
                  onChange={(v) => {
                    if (typeof v === "number")
                      updateSettings({ maxCatchUpTicks: v }, "Update maxCatchUpTicks");
                  }}
                />
              </Form.Item>
              <Form.Item label={i18n.t("project.viewportWidth")}>
                <InputNumber
                  min={64}
                  max={7680}
                  value={manifest.settings.viewport.width}
                  onChange={(v) => {
                    if (typeof v === "number")
                      updateSettings(
                        { viewport: { ...manifest.settings.viewport, width: v } },
                        "Update viewport width",
                      );
                  }}
                />
              </Form.Item>
              <Form.Item label={i18n.t("project.viewportHeight")}>
                <InputNumber
                  min={64}
                  max={4320}
                  value={manifest.settings.viewport.height}
                  onChange={(v) => {
                    if (typeof v === "number")
                      updateSettings(
                        { viewport: { ...manifest.settings.viewport, height: v } },
                        "Update viewport height",
                      );
                  }}
                />
              </Form.Item>
            </Space>

            <Space wrap size="large">
              <Form.Item label={i18n.t("project.scaleMode")}>
                <Select
                  style={{ width: 160 }}
                  value={manifest.settings.viewport.scaleMode}
                  options={[
                    { value: "letterbox", label: "letterbox" },
                    { value: "stretch", label: "stretch" },
                    { value: "integer", label: "integer" },
                  ]}
                  onChange={(val) =>
                    updateSettings(
                      { viewport: { ...manifest.settings.viewport, scaleMode: val } },
                      "Update scaleMode",
                    )
                  }
                />
              </Form.Item>
              <Form.Item label={i18n.t("project.pixelArt")}>
                <Switch
                  checked={manifest.settings.viewport.pixelArt}
                  onChange={(checked) =>
                    updateSettings(
                      { viewport: { ...manifest.settings.viewport, pixelArt: checked } },
                      "Toggle pixelArt",
                    )
                  }
                />
              </Form.Item>
              <Form.Item label={i18n.t("project.physicsAdapter")}>
                <Select
                  style={{ width: 160 }}
                  value={manifest.settings.physics.adapter}
                  options={[
                    { value: "none", label: "none" },
                    { value: "simple", label: "simple" },
                    { value: "rapier", label: "rapier (v0.7)" },
                  ]}
                  onChange={(val) =>
                    updateSettings({ physics: { adapter: val } }, "Change physics adapter")
                  }
                />
              </Form.Item>
            </Space>

            <Form.Item label={i18n.t("project.seed")}>
              <Space>
                <Text code>{manifest.seed}</Text>
                <Popconfirm
                  title={i18n.t("project.resetSeedWarning")}
                  onConfirm={() =>
                    onUpdateManifest(
                      { ...manifest, seed: Math.floor(Date.now() % 2147483647) },
                      "Reset project seed",
                    )
                  }
                >
                  <Button danger size="small">
                    {i18n.t("project.resetSeed")}
                  </Button>
                </Popconfirm>
              </Space>
            </Form.Item>
          </Form>
        </Card>

        <Card title={i18n.t("project.audioBuses")}>
          <Table<AudioBusConfig>
            size="small"
            pagination={false}
            rowKey="id"
            dataSource={[...buses]}
            columns={[
              { title: "ID", dataIndex: "id", width: 70 },
              {
                title: "Name",
                dataIndex: "name",
                render: (val: string, _rec, idx) => (
                  <Input
                    size="small"
                    value={val}
                    onChange={(e) => updateBus(idx, { name: e.target.value })}
                  />
                ),
              },
              {
                title: "Volume",
                dataIndex: "volume",
                width: 110,
                render: (val: number, _rec, idx) => (
                  <InputNumber
                    size="small"
                    min={0}
                    max={1}
                    step={0.1}
                    value={val}
                    onChange={(v) => {
                      if (typeof v === "number") updateBus(idx, { volume: v });
                    }}
                  />
                ),
              },
              {
                title: "Max Concurrent",
                dataIndex: "maxConcurrent",
                width: 130,
                render: (val: number | null, _rec, idx) => (
                  <InputNumber
                    size="small"
                    min={1}
                    placeholder="∞"
                    value={val ?? undefined}
                    onChange={(v) =>
                      updateBus(idx, { maxConcurrent: typeof v === "number" ? v : null })
                    }
                  />
                ),
              },
              {
                title: "Overflow",
                dataIndex: "onOverflow",
                width: 140,
                render: (val: "reject" | "stealOldest", _rec, idx) => (
                  <Select
                    size="small"
                    value={val}
                    style={{ width: 120 }}
                    options={[
                      { value: "stealOldest", label: "stealOldest" },
                      { value: "reject", label: "reject" },
                    ]}
                    onChange={(next) => updateBus(idx, { onOverflow: next })}
                  />
                ),
              },
            ]}
          />
        </Card>
      </Space>
    </div>
  );
}
