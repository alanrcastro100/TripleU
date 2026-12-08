/// <reference types="vite/client" />
import { BookOutlined, FolderOpenOutlined, PlusOutlined, SettingOutlined } from "@ant-design/icons";
import type { ViewportConfig } from "@tripleu/runtime";
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Select,
  Space,
  Switch,
  Typography,
} from "antd";
import { useState } from "react";
import type { EditorI18n } from "../i18n/i18n.js";
import { HEADING_FONT_FAMILY } from "../theme/themes.js";

const { Title, Text } = Typography;

// Optional custom logo override: drop `logo.(svg|png)` into `apps/editor/src/assets/` or `apps/editor/src/assets/icons/`
const customLogoModules = import.meta.glob<string>(
  ["../assets/logo.{svg,png}", "../assets/icons/logo.{svg,png}"],
  {
    eager: true,
    import: "default",
  },
);
const CUSTOM_LOGO_URL =
  Object.entries(customLogoModules).find(([p]) => p.endsWith(".svg"))?.[1] ??
  Object.values(customLogoModules)[0];

export interface WelcomeScreenProps {
  readonly i18n: EditorI18n;
  readonly recentProjects: readonly string[];
  readonly onCreateProject: (opts: {
    name: string;
    projectDir: string;
    tickRate: number;
    viewport: ViewportConfig;
  }) => Promise<void>;
  readonly onOpenProject: (manifestPath: string) => Promise<void>;
  readonly onOpenSettings: () => void;
  readonly onOpenDocs?: () => void;
}

function slugifyProjectName(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "my-game"
  );
}

function WelcomeLogoWatermark() {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        right: -40,
        bottom: -40,
        width: 460,
        height: 460,
        pointerEvents: "none",
        userSelect: "none",
        opacity: 0.15,
        zIndex: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {CUSTOM_LOGO_URL ? (
        <img
          src={CUSTOM_LOGO_URL}
          alt=""
          style={{ width: "100%", height: "100%", objectFit: "contain" }}
        />
      ) : (
        <svg viewBox="0 0 240 240" width="100%" height="100%">
          <rect
            x="16"
            y="16"
            width="208"
            height="208"
            rx="36"
            fill="none"
            stroke="currentColor"
            strokeWidth="12"
          />
          <text
            x="120"
            y="144"
            textAnchor="middle"
            fill="currentColor"
            fontSize="92"
            fontWeight="800"
            fontFamily="Lato, sans-serif"
            letterSpacing="-4"
          >
            3U
          </text>
        </svg>
      )}
    </div>
  );
}

export function WelcomeScreen({
  i18n,
  recentProjects,
  onCreateProject,
  onOpenProject,
  onOpenSettings,
  onOpenDocs,
}: WelcomeScreenProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [dirManuallyEdited, setDirManuallyEdited] = useState(false);
  const [openPath, setOpenPath] = useState("");
  const [openModal, setOpenModal] = useState(false);
  const [form] = Form.useForm<{
    name: string;
    projectDir: string;
    tickRate: number;
    viewportWidth: number;
    viewportHeight: number;
    scaleMode: ViewportConfig["scaleMode"];
    pixelArt: boolean;
  }>();

  const handleCreate = async () => {
    const values = await form.validateFields();
    await onCreateProject({
      name: values.name,
      projectDir: values.projectDir,
      tickRate: values.tickRate,
      viewport: {
        width: values.viewportWidth,
        height: values.viewportHeight,
        scaleMode: values.scaleMode,
        pixelArt: values.pixelArt,
      },
    });
    setCreateOpen(false);
  };

  const handleOpen = async () => {
    if (!openPath.trim()) return;
    await onOpenProject(openPath.trim());
    setOpenModal(false);
  };

  return (
    <div style={{ position: "relative", minHeight: "100%", overflow: "hidden" }}>
      <WelcomeLogoWatermark />
      <div style={{ position: "relative", zIndex: 1, maxWidth: 840, margin: "48px auto", padding: "0 24px" }}>
        <Space direction="vertical" size="large" style={{ width: "100%" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <Title level={2} style={{ margin: 0, fontFamily: HEADING_FONT_FAMILY }}>
              {i18n.t("app.title")}
            </Title>
            <Space>
              {onOpenDocs ? (
                <Button icon={<BookOutlined />} onClick={onOpenDocs}>
                  {i18n.t("docs.open")}
                </Button>
              ) : null}
              <Button icon={<SettingOutlined />} onClick={onOpenSettings}>
                {i18n.t("nav.settings")}
              </Button>
            </Space>
          </div>

          <Space>
            <Button
              type="primary"
              size="large"
              icon={<PlusOutlined />}
              onClick={() => setCreateOpen(true)}
            >
              {i18n.t("welcome.createProject")}
            </Button>
            <Button
              size="large"
              icon={<FolderOpenOutlined />}
              onClick={() => setOpenModal(true)}
            >
              {i18n.t("welcome.openProject")}
            </Button>
          </Space>

          <Card title={i18n.t("welcome.recentProjects")}>
            {recentProjects.length === 0 ? (
              <Text type="secondary">{i18n.t("welcome.noRecent")}</Text>
            ) : (
              <List
                dataSource={[...recentProjects]}
                renderItem={(path) => (
                  <List.Item
                    actions={[
                      <Button key="open" type="link" onClick={() => void onOpenProject(path)}>
                        {i18n.t("welcome.openProject")}
                      </Button>,
                    ]}
                  >
                    <Text code>{path}</Text>
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Space>

        <Modal
          title={i18n.t("welcome.createProject")}
          open={createOpen}
          onOk={() => void handleCreate()}
          onCancel={() => {
            setCreateOpen(false);
            setDirManuallyEdited(false);
          }}
          okText={i18n.t("welcome.create")}
          transitionName=""
          maskTransitionName=""
        >
          <Form
            form={form}
            layout="vertical"
            initialValues={{
              name: "My TripleU Game",
              projectDir: "/projects/my-tripleu-game",
              tickRate: 60,
              viewportWidth: 1920,
              viewportHeight: 1080,
              scaleMode: "letterbox",
              pixelArt: false,
            }}
          >
            <Form.Item name="name" label={i18n.t("welcome.projectName")} rules={[{ required: true }]}>
              <Input
                onChange={(e) => {
                  if (!dirManuallyEdited) {
                    form.setFieldValue("projectDir", `/projects/${slugifyProjectName(e.target.value)}`);
                  }
                }}
              />
            </Form.Item>
            <Form.Item
              name="projectDir"
              label={i18n.t("welcome.projectDir")}
              rules={[{ required: true }]}
            >
              <Input onChange={() => setDirManuallyEdited(true)} />
            </Form.Item>
            <Form.Item name="tickRate" label={i18n.t("project.tickRate")}>
              <InputNumber min={15} max={240} style={{ width: "100%" }} />
            </Form.Item>
            <Space style={{ width: "100%" }} size={12}>
              <Form.Item
                name="viewportWidth"
                label={i18n.t("project.viewportWidth")}
                rules={[{ required: true }]}
                style={{ flex: 1 }}
              >
                <InputNumber min={160} max={7680} style={{ width: "100%" }} />
              </Form.Item>
              <Form.Item
                name="viewportHeight"
                label={i18n.t("project.viewportHeight")}
                rules={[{ required: true }]}
                style={{ flex: 1 }}
              >
                <InputNumber min={120} max={4320} style={{ width: "100%" }} />
              </Form.Item>
            </Space>
            <Space style={{ width: "100%", alignItems: "center" }} size={16}>
              <Form.Item name="scaleMode" label={i18n.t("project.scaleMode")} style={{ width: 200 }}>
                <Select
                  options={[
                    { value: "letterbox", label: "Letterbox" },
                    { value: "stretch", label: "Stretch" },
                    { value: "integer", label: "Integer" },
                  ]}
                />
              </Form.Item>
              <Form.Item
                name="pixelArt"
                label={i18n.t("project.pixelArt")}
                valuePropName="checked"
              >
                <Switch />
              </Form.Item>
            </Space>
          </Form>
        </Modal>

        <Modal
          title={i18n.t("welcome.openProject")}
          open={openModal}
          onOk={() => void handleOpen()}
          onCancel={() => setOpenModal(false)}
          transitionName=""
          maskTransitionName=""
        >
          <Input
            value={openPath}
            onChange={(e) => setOpenPath(e.target.value)}
            placeholder="/projects/my-game/project.u3proj"
          />
        </Modal>
      </div>
    </div>
  );
}
