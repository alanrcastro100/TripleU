import { BookOutlined, ReloadOutlined } from "@ant-design/icons";
import { Button, Form, Input, InputNumber, Modal, Select, Space, Switch, Tabs, Typography } from "antd";
import { useState } from "react";
import {
  DEFAULT_EDITOR_KEYMAP,
  formatShortcutEvent,
  type EditorKeymap,
  type EditorSettings,
} from "../core/EditorSettings.js";
import type { EditorI18n } from "../i18n/i18n.js";

const { Text } = Typography;

export interface SettingsModalProps {
  readonly open: boolean;
  readonly i18n: EditorI18n;
  readonly settings: EditorSettings;
  readonly onChange: (next: EditorSettings) => void;
  readonly onOpenDocs?: () => void;
  readonly onClose: () => void;
}

const SHORTCUT_FIELDS: readonly { readonly key: keyof EditorKeymap; readonly labelKey: string }[] = [
  { key: "save", labelKey: "settings.shortcut.save" },
  { key: "undo", labelKey: "settings.shortcut.undo" },
  { key: "redo", labelKey: "settings.shortcut.redo" },
  { key: "importAsset", labelKey: "settings.shortcut.importAsset" },
  { key: "toolSelect", labelKey: "settings.shortcut.toolSelect" },
  { key: "toolMove", labelKey: "settings.shortcut.toolMove" },
  { key: "toolRotate", labelKey: "settings.shortcut.toolRotate" },
  { key: "toolScale", labelKey: "settings.shortcut.toolScale" },
];

export function SettingsModal({
  open,
  i18n,
  settings,
  onChange,
  onOpenDocs,
  onClose,
}: SettingsModalProps) {
  const [capturingKey, setCapturingKey] = useState<keyof EditorKeymap | null>(null);

  return (
    <Modal
      title={i18n.t("settings.title")}
      open={open}
      onCancel={() => {
        setCapturingKey(null);
        onClose();
      }}
      footer={null}
      width={560}
      transitionName=""
      maskTransitionName=""
    >
      <Tabs
        items={[
          {
            key: "general",
            label: i18n.t("settings.tab.general"),
            children: (
              <Form layout="vertical">
                <Form.Item label={i18n.t("settings.theme")}>
                  <Select
                    value={settings.theme}
                    options={[
                      { value: "light", label: i18n.t("settings.theme.light") },
                      { value: "night", label: i18n.t("settings.theme.night") },
                    ]}
                    onChange={(theme) => onChange({ ...settings, theme })}
                  />
                </Form.Item>
                <Form.Item label={i18n.t("settings.locale")}>
                  <Select
                    value={settings.locale}
                    options={i18n.getAvailableLocales().map((loc) => ({ value: loc, label: loc }))}
                    onChange={(locale) => onChange({ ...settings, locale })}
                  />
                </Form.Item>
                <Form.Item label={i18n.t("settings.externalEditor")}>
                  <Input
                    value={settings.externalEditorCommand}
                    onChange={(e) =>
                      onChange({ ...settings, externalEditorCommand: e.target.value })
                    }
                  />
                </Form.Item>
                {onOpenDocs ? (
                  <Form.Item label={i18n.t("docs.title")}>
                    <Button
                      icon={<BookOutlined />}
                      onClick={() => {
                        onClose();
                        onOpenDocs();
                      }}
                    >
                      {i18n.t("docs.open")}
                    </Button>
                  </Form.Item>
                ) : null}
              </Form>
            ),
          },
          {
            key: "editor",
            label: i18n.t("settings.tab.editor"),
            children: (
              <Form layout="vertical">
                <Form.Item label={i18n.t("settings.autosaveInterval")}>
                  <InputNumber
                    min={30}
                    max={3600}
                    style={{ width: "100%" }}
                    value={settings.autosaveIntervalSec}
                    onChange={(v) => {
                      if (typeof v === "number") onChange({ ...settings, autosaveIntervalSec: v });
                    }}
                  />
                </Form.Item>
                <Form.Item label={i18n.t("settings.backupRetention")}>
                  <InputNumber
                    min={1}
                    max={50}
                    style={{ width: "100%" }}
                    value={settings.backupRetentionCount}
                    onChange={(v) => {
                      if (typeof v === "number") onChange({ ...settings, backupRetentionCount: v });
                    }}
                  />
                </Form.Item>
                <Form.Item label={i18n.t("settings.autoRestart")}>
                  <Switch
                    checked={settings.autoRestartOnScriptChange}
                    onChange={(checked) =>
                      onChange({ ...settings, autoRestartOnScriptChange: checked })
                    }
                  />
                </Form.Item>
                <Form.Item label={i18n.t("settings.confirmBeforeDelete")}>
                  <Switch
                    checked={settings.confirmBeforeDeleteNode}
                    onChange={(checked) =>
                      onChange({ ...settings, confirmBeforeDeleteNode: checked })
                    }
                  />
                </Form.Item>
              </Form>
            ),
          },
          {
            key: "shortcuts",
            label: i18n.t("settings.tab.shortcuts"),
            children: (
              <Space direction="vertical" size={10} style={{ width: "100%" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <Text type="secondary">{i18n.t("settings.shortcutsHint")}</Text>
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    onClick={() => onChange({ ...settings, keymap: DEFAULT_EDITOR_KEYMAP })}
                  >
                    {i18n.t("settings.resetShortcuts")}
                  </Button>
                </div>
                {SHORTCUT_FIELDS.map(({ key, labelKey }) => {
                  const isCapturing = capturingKey === key;
                  return (
                    <div
                      key={key}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <Text>{i18n.t(labelKey)}</Text>
                      <Input
                        readOnly
                        style={{ width: 170, textAlign: "center", cursor: "pointer" }}
                        value={isCapturing ? i18n.t("settings.pressKeys") : settings.keymap[key]}
                        onFocus={() => setCapturingKey(key)}
                        onBlur={() => setCapturingKey(null)}
                        onKeyDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (e.key === "Escape") {
                            setCapturingKey(null);
                            return;
                          }
                          const formatted = formatShortcutEvent(e);
                          if (formatted) {
                            onChange({
                              ...settings,
                              keymap: { ...settings.keymap, [key]: formatted },
                            });
                            setCapturingKey(null);
                          }
                        }}
                      />
                    </div>
                  );
                })}
              </Space>
            ),
          },
        ]}
      />
    </Modal>
  );
}
