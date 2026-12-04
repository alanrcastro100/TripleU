import { Form, Input, InputNumber, Modal, Select, Switch } from "antd";
import type { EditorSettings } from "../core/EditorSettings.js";
import type { EditorI18n } from "../i18n/i18n.js";

export interface SettingsModalProps {
  readonly open: boolean;
  readonly i18n: EditorI18n;
  readonly settings: EditorSettings;
  readonly onChange: (next: EditorSettings) => void;
  readonly onClose: () => void;
}

export function SettingsModal({
  open,
  i18n,
  settings,
  onChange,
  onClose,
}: SettingsModalProps) {
  return (
    <Modal title={i18n.t("settings.title")} open={open} onCancel={onClose} footer={null}>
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
        <Form.Item label={i18n.t("settings.externalEditor")}>
          <Input
            value={settings.externalEditorCommand}
            onChange={(e) => onChange({ ...settings, externalEditorCommand: e.target.value })}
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
      </Form>
    </Modal>
  );
}
