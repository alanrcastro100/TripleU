import { BookOutlined, FolderOpenOutlined, PlusOutlined, SettingOutlined } from "@ant-design/icons";
import { Button, Card, Form, Input, InputNumber, List, Modal, Space, Typography } from "antd";
import { useState } from "react";
import type { EditorI18n } from "../i18n/i18n.js";
import { HEADING_FONT_FAMILY } from "../theme/themes.js";

const { Title, Text } = Typography;

export interface WelcomeScreenProps {
  readonly i18n: EditorI18n;
  readonly recentProjects: readonly string[];
  readonly onCreateProject: (opts: {
    name: string;
    projectDir: string;
    tickRate: number;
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
  const [form] = Form.useForm<{ name: string; projectDir: string; tickRate: number }>();

  const handleCreate = async () => {
    const values = await form.validateFields();
    await onCreateProject(values);
    setCreateOpen(false);
  };

  const handleOpen = async () => {
    if (!openPath.trim()) return;
    await onOpenProject(openPath.trim());
    setOpenModal(false);
  };

  return (
    <div style={{ maxWidth: 840, margin: "48px auto", padding: "0 24px" }}>
      <Space direction="vertical" size="large" style={{ width: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <Title level={2} style={{ margin: 0, fontFamily: HEADING_FONT_FAMILY }}>
              {i18n.t("app.title")}
            </Title>
            <Text type="secondary">{i18n.t("welcome.subtitle")}</Text>
          </div>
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
  );
}
