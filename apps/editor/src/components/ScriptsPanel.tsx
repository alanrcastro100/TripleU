import { CodeOutlined, PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import type { ProjectManifest } from "@tripleu/runtime";
import { Button, Card, Form, Input, List, Modal, Space, Table, Tag, Typography } from "antd";
import { useState } from "react";
import type { ScriptDiagnostic } from "../core/ScriptCompiler.js";
import type { EditorI18n } from "../i18n/i18n.js";

const { Text } = Typography;

export interface ScriptsPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly diagnostics: readonly ScriptDiagnostic[];
  readonly onCreateScript: (opts: { className: string; relPath: string }) => Promise<void>;
  readonly onOpenExternal: (relPath: string) => Promise<void>;
  readonly onRebuild: () => Promise<void>;
}

export function ScriptsPanel({
  i18n,
  manifest,
  diagnostics,
  onCreateScript,
  onOpenExternal,
  onRebuild,
}: ScriptsPanelProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [form] = Form.useForm<{ className: string; relPath: string }>();

  const scriptEntries = Object.entries(manifest.scripts);

  const handleCreate = async () => {
    const vals = await form.validateFields();
    await onCreateScript(vals);
    setCreateOpen(false);
    form.resetFields();
  };

  return (
    <div style={{ padding: 16 }}>
      <Space style={{ marginBottom: 12, width: "100%", justifyContent: "space-between" }}>
        <Text strong>{i18n.t("scripts.title")}</Text>
        <Space>
          <Button size="small" icon={<ReloadOutlined />} onClick={() => void onRebuild()}>
            {i18n.t("scripts.rebuild")}
          </Button>
          <Button
            type="primary"
            size="small"
            icon={<PlusOutlined />}
            onClick={() => setCreateOpen(true)}
          >
            {i18n.t("scripts.create")}
          </Button>
        </Space>
      </Space>

      <List
        size="small"
        bordered
        dataSource={scriptEntries}
        style={{ marginBottom: 16 }}
        renderItem={([id, entry]) => (
          <List.Item
            actions={[
              <Button
                key="open"
                size="small"
                icon={<CodeOutlined />}
                onClick={() => void onOpenExternal(entry.path)}
              >
                {i18n.t("scripts.openExternal")}
              </Button>,
            ]}
          >
            <Space>
              <Text strong>{entry.key}</Text>
              <Text type="secondary">{entry.path}</Text>
              <Text code style={{ fontSize: 11 }}>
                {id.slice(0, 8)}
              </Text>
            </Space>
          </List.Item>
        )}
      />

      <Card size="small" title={i18n.t("scripts.diagnostics")}>
        {diagnostics.length === 0 ? (
          <Text type="secondary">{i18n.t("scripts.noDiagnostics")}</Text>
        ) : (
          <Table<ScriptDiagnostic>
            size="small"
            pagination={false}
            rowKey={(r) => `${r.file}:${r.line}:${r.column}:${r.code}`}
            dataSource={[...diagnostics]}
            columns={[
              {
                title: "Severity",
                dataIndex: "severity",
                width: 90,
                render: (s: string) => (
                  <Tag color={s === "error" ? "error" : "warning"}>{s}</Tag>
                ),
              },
              {
                title: "Location",
                width: 220,
                render: (_v, r) => (
                  <Text code>
                    {r.file}:{r.line}:{r.column}
                  </Text>
                ),
              },
              { title: "Code", dataIndex: "code", width: 180 },
              { title: "Message", dataIndex: "message" },
            ]}
          />
        )}
      </Card>

      <Modal
        title={i18n.t("scripts.create")}
        open={createOpen}
        onOk={() => void handleCreate()}
        onCancel={() => setCreateOpen(false)}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ className: "PlayerController", relPath: "scripts/player-controller.ts" }}
        >
          <Form.Item name="className" label="Class Name (PascalCase)" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="relPath" label="Relative Path" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
