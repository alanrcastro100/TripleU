export type EditorThemeMode = "light" | "night";

export interface EditorKeymap {
  readonly save: string;
  readonly undo: string;
  readonly redo: string;
  readonly importAsset: string;
  readonly toolSelect: string;
  readonly toolMove: string;
  readonly toolRotate: string;
  readonly toolScale: string;
}

export const DEFAULT_EDITOR_KEYMAP: EditorKeymap = Object.freeze({
  save: "Ctrl+S",
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
  importAsset: "Ctrl+I",
  toolSelect: "Q",
  toolMove: "W",
  toolRotate: "E",
  toolScale: "R",
});

export interface EditorSettings {
  readonly theme: EditorThemeMode;
  readonly locale: string;
  readonly autosaveIntervalSec: number;
  readonly backupRetentionCount: number;
  readonly externalEditorCommand: string;
  readonly autoRestartOnScriptChange: boolean;
  readonly confirmBeforeDeleteNode: boolean;
  readonly keymap: EditorKeymap;
  readonly recentProjects: readonly string[];
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = Object.freeze({
  theme: "night",
  locale: "en",
  autosaveIntervalSec: 120,
  backupRetentionCount: 10,
  externalEditorCommand: "code",
  autoRestartOnScriptChange: false,
  confirmBeforeDeleteNode: true,
  keymap: DEFAULT_EDITOR_KEYMAP,
  recentProjects: Object.freeze([]),
});

export function formatShortcutEvent(e: {
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly key: string;
}): string | null {
  const rawKey = e.key;
  if (
    rawKey === "Control" ||
    rawKey === "Shift" ||
    rawKey === "Alt" ||
    rawKey === "Meta"
  ) {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  const normalizedKey = rawKey.length === 1 ? rawKey.toUpperCase() : rawKey;
  parts.push(normalizedKey);
  return parts.join("+");
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, Math.round(val)));
}

function parseKeymap(raw: unknown): EditorKeymap {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return DEFAULT_EDITOR_KEYMAP;
  }
  const obj = raw as Record<string, unknown>;
  const pick = (k: keyof EditorKeymap): string =>
    typeof obj[k] === "string" && (obj[k] as string).trim().length > 0
      ? (obj[k] as string).trim()
      : DEFAULT_EDITOR_KEYMAP[k];

  return Object.freeze({
    save: pick("save"),
    undo: pick("undo"),
    redo: pick("redo"),
    importAsset: pick("importAsset"),
    toolSelect: pick("toolSelect"),
    toolMove: pick("toolMove"),
    toolRotate: pick("toolRotate"),
    toolScale: pick("toolScale"),
  });
}

export function parseEditorSettings(raw: unknown): EditorSettings {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return DEFAULT_EDITOR_SETTINGS;
  }
  const obj = raw as Record<string, unknown>;

  const theme: EditorThemeMode =
    obj.theme === "light" || obj.theme === "night"
      ? obj.theme
      : DEFAULT_EDITOR_SETTINGS.theme;

  const locale =
    typeof obj.locale === "string" && obj.locale.trim().length > 0
      ? obj.locale.trim()
      : DEFAULT_EDITOR_SETTINGS.locale;

  const autosaveIntervalSec = clampInt(
    obj.autosaveIntervalSec,
    30,
    3600,
    DEFAULT_EDITOR_SETTINGS.autosaveIntervalSec,
  );

  const backupRetentionCount = clampInt(
    obj.backupRetentionCount,
    1,
    50,
    DEFAULT_EDITOR_SETTINGS.backupRetentionCount,
  );

  const externalEditorCommand =
    typeof obj.externalEditorCommand === "string" && obj.externalEditorCommand.trim().length > 0
      ? obj.externalEditorCommand.trim()
      : DEFAULT_EDITOR_SETTINGS.externalEditorCommand;

  const autoRestartOnScriptChange =
    typeof obj.autoRestartOnScriptChange === "boolean"
      ? obj.autoRestartOnScriptChange
      : DEFAULT_EDITOR_SETTINGS.autoRestartOnScriptChange;

  const confirmBeforeDeleteNode =
    typeof obj.confirmBeforeDeleteNode === "boolean"
      ? obj.confirmBeforeDeleteNode
      : DEFAULT_EDITOR_SETTINGS.confirmBeforeDeleteNode;

  const keymap = parseKeymap(obj.keymap);

  const recentProjects = Array.isArray(obj.recentProjects)
    ? obj.recentProjects
        .filter((p): p is string => typeof p === "string" && p.length > 0)
        .slice(0, 10)
    : [];

  return Object.freeze({
    theme,
    locale,
    autosaveIntervalSec,
    backupRetentionCount,
    externalEditorCommand,
    autoRestartOnScriptChange,
    confirmBeforeDeleteNode,
    keymap,
    recentProjects: Object.freeze(recentProjects),
  });
}

export function addRecentProject(
  settings: EditorSettings,
  manifestPath: string,
): EditorSettings {
  const next = [
    manifestPath,
    ...settings.recentProjects.filter((p) => p !== manifestPath),
  ].slice(0, 10);
  return Object.freeze({
    ...settings,
    recentProjects: Object.freeze(next),
  });
}
