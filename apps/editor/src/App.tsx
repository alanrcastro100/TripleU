import {
  AppstoreOutlined,
  CodeOutlined,
  ExportOutlined,
  FolderOutlined,
  PictureOutlined,
  PlayCircleOutlined,
  RedoOutlined,
  SaveOutlined,
  SettingOutlined,
  SlidersOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import type {
  ScriptConstructor,
  SerializedNode,
  SerializedNodeType,
} from "@tripleu/runtime";
import {
  Alert,
  Button,
  ConfigProvider,
  Dropdown,
  Layout,
  List,
  Menu,
  Modal,
  Select,
  Space,
  Splitter,
  Tag,
  Typography,
  message,
  notification,
} from "antd";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileManagerPanel } from "./components/FileManagerPanel.js";
import { HierarchyPanel } from "./components/HierarchyPanel.js";
import { InspectorPanel } from "./components/InspectorPanel.js";
import { ObjectEditorPanel } from "./components/ObjectEditorPanel.js";
import { PlayInEditorPanel } from "./components/PlayInEditorPanel.js";
import { ProjectDetailsPanel } from "./components/ProjectDetailsPanel.js";
import { SceneViewport } from "./components/SceneViewport.js";
import { ScriptsPanel } from "./components/ScriptsPanel.js";
import { SettingsModal } from "./components/SettingsModal.js";
import { WelcomeScreen } from "./components/WelcomeScreen.js";
import { AssetManagerService } from "./core/AssetManagerService.js";
import { projectSceneToSnapshot } from "./core/DocumentSnapshotProjector.js";
import type { EditorDocument, EditorDocumentState } from "./core/EditorDocument.js";
import {
  DEFAULT_EDITOR_SETTINGS,
  addRecentProject,
  parseEditorSettings,
  type EditorSettings,
} from "./core/EditorSettings.js";
import { MemoryProjectFs, joinPath, type ProjectFs } from "./core/ProjectFs.js";
import { ProjectPersistence } from "./core/ProjectPersistence.js";
import type { ScriptDiagnostic } from "./core/ScriptCompiler.js";
import { ScriptManagerService } from "./core/ScriptManagerService.js";
import { generateAssetsGenTs } from "./core/assets-gen.js";
import {
  createDeleteAnimClipCommand,
  createDeleteSoundStateCommand,
  createDeleteTweenCommand,
  createSetDefaultClipCommand,
  createSetNineSliceCommand,
  createSetSoundInitialStateCommand,
  createSetSpritesheetCommand,
  createUpsertAnimClipCommand,
  createUpsertSoundStateCommand,
  createUpsertTweenCommand,
} from "./core/object-editor.js";
import {
  exportDesktopBundle,
  type DesktopExportTarget,
} from "./core/DesktopExportPipeline.js";
import { exportWebBundle, type ExportedFileRecord } from "./core/WebExportPipeline.js";
import {
  createAddNodeCommand,
  createAttachScriptCommand,
  createDeleteNodeCommand,
  createDetachScriptCommand,
  createReparentNodeCommand,
  createUpdateManifestCommand,
  createUpdateNodeCommand,
  createUpdateTransformCommand,
  findSerializedNode,
} from "./core/scene-commands.js";
import {
  createAddSceneInstanceCommand,
  createNewSceneCommand,
  createPruneStaleOverridesCommand,
  createRevertAllOverridesCommand,
  createRevertOverrideFieldCommand,
  createSetInstanceOverrideCommand,
  resolveInstanceInspection,
  wouldCreateSceneCycle,
  type SceneSelection,
} from "./core/scene-instance-editor.js";
import enBundle from "./i18n/editor-translations/en.json";
import esBundle from "./i18n/editor-translations/es.json";
import { EditorI18n } from "./i18n/i18n.js";
import {
  TauriProjectFs,
  isTauriEnvironment,
  openInExternalEditor,
} from "./tauri/TauriBridge.js";
import { HEADING_FONT_FAMILY, getAntdTheme } from "./theme/themes.js";

const { Header, Content } = Layout;
const { Text } = Typography;

type ActiveTab = "scene" | "object" | "files" | "scripts" | "project";
const SETTINGS_STORAGE_KEY = "tripleu.editor.settings.v1";

function loadInitialSettings(): EditorSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_EDITOR_SETTINGS;
    return parseEditorSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_EDITOR_SETTINGS;
  }
}

export function App() {
  const fsRef = useRef<ProjectFs>(
    isTauriEnvironment() ? new TauriProjectFs() : new MemoryProjectFs(),
  );
  const persistence = useMemo(() => new ProjectPersistence(fsRef.current), []);

  const [settings, setSettings] = useState<EditorSettings>(loadInitialSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [doc, setDoc] = useState<EditorDocument | null>(null);
  const [docState, setDocState] = useState<EditorDocumentState | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("scene");
  const [selection, setSelection] = useState<SceneSelection | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playKey, setPlayKey] = useState(0);
  const [scriptsStale, setScriptsStale] = useState(false);
  const [diagnostics, setDiagnostics] = useState<readonly ScriptDiagnostic[]>([]);
  const [compiledScripts] = useState<Readonly<Record<string, ScriptConstructor>>>({});
  const [exportResult, setExportResult] = useState<{
    readonly outDir: string;
    readonly files: readonly ExportedFileRecord[];
    readonly totalBytes: number;
    readonly rapierExcluded: boolean;
    readonly warnings: readonly string[];
  } | null>(null);
  const nodeSeqRef = useRef(1);

  const i18n = useMemo(
    () => new EditorI18n({ en: enBundle, es: esBundle }, settings.locale),
    [settings.locale],
  );

  const assetService = useMemo(
    () => (doc ? new AssetManagerService(fsRef.current, doc) : null),
    [doc],
  );
  const scriptService = useMemo(
    () =>
      doc
        ? new ScriptManagerService(fsRef.current, doc, {
            async compile() {
              return { ok: true, bundleCode: "", diagnostics: [], buildId: 1 };
            },
          })
        : null,
    [doc],
  );

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    if (!doc) return;
    setDocState(doc.state);
    return doc.subscribe((next) => setDocState(next));
  }, [doc]);

  // Autosave scheduler
  useEffect(() => {
    if (!doc) return;
    const ms = settings.autosaveIntervalSec * 1000;
    const id = window.setInterval(() => {
      void persistence.writeAutosaveBackup(doc, settings.backupRetentionCount);
    }, ms);
    return () => window.clearInterval(id);
  }, [doc, persistence, settings.autosaveIntervalSec, settings.backupRetentionCount]);

  // Script rebuild listener -> trigger Play-in-Editor restart banner
  useEffect(() => {
    if (!scriptService) return;
    return scriptService.onBuildComplete((res) => {
      setDiagnostics(res.diagnostics);
      if (playing && res.ok) {
        if (settings.autoRestartOnScriptChange) {
          setPlayKey((k) => k + 1);
          setScriptsStale(false);
        } else {
          setScriptsStale(true);
        }
      }
    });
  }, [scriptService, playing, settings.autoRestartOnScriptChange]);

  const handleCreateProject = async (opts: {
    name: string;
    projectDir: string;
    tickRate: number;
  }) => {
    try {
      const created = await persistence.createProject(opts);
      setDoc(created);
      setSettings((s) => addRecentProject(s, created.state.manifestPath));
      setSelection(null);
      setActiveTab("scene");
    } catch (err) {
      void message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenProject = async (manifestPath: string) => {
    try {
      const opened = await persistence.openProject(manifestPath);
      setDoc(opened);
      setSettings((s) => addRecentProject(s, manifestPath));
      setSelection(null);
      setActiveTab("scene");
    } catch (err) {
      void message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSave = async () => {
    if (!doc) return;
    try {
      await persistence.saveProject(doc);
      void message.success(i18n.t("toolbar.saved"));
    } catch (err) {
      void message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportWeb = async () => {
    if (!doc || !docState) return;
    try {
      const result = await exportWebBundle({
        fs: fsRef.current,
        projectDir: docState.projectDir,
        manifest: docState.manifest,
        scenes: docState.scenes,
      });
      setExportResult(result);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportDesktop = async (target: DesktopExportTarget) => {
    if (!doc || !docState) return;
    try {
      const result = await exportDesktopBundle({
        fs: fsRef.current,
        projectDir: docState.projectDir,
        manifest: docState.manifest,
        scenes: docState.scenes,
        target,
      });
      setExportResult(result);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddNode = (parentId: string, type: SerializedNodeType) => {
    if (!doc || !docState) return;
    const id = `${type.toLowerCase()}_${nodeSeqRef.current++}`;
    const node: SerializedNode = {
      id,
      type,
      name: `${type}_${nodeSeqRef.current - 1}`,
      ...(type === "EntityText" ? { text: "New Text", mode: "standard" } : {}),
      ...(type === "CoreSysGrid" || type === "CoreSysGridSeq"
        ? { cellWidth: 32, cellHeight: 32, cols: 8, rows: 6 }
        : {}),
    };
    doc.execute(createAddNodeCommand(docState.activeSceneId, parentId, node));
    setSelection({ kind: "node", nodeId: id });
  };

  const handleOpenScene = (sceneId: string) => {
    if (!doc) return;
    doc.setActiveScene(sceneId);
    setSelection(null);
    setActiveTab("scene");
  };

  const handleCreateScene = async (opts: { name: string; relPath: string }) => {
    if (!doc || !docState) return;
    const sceneId = crypto.randomUUID();
    const keyBase = opts.name
      .replace(/[^a-zA-Z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .map((part, idx) =>
        idx === 0
          ? part.charAt(0).toLowerCase() + part.slice(1)
          : part.charAt(0).toUpperCase() + part.slice(1),
      )
      .join("");
    const key = `scenes.${keyBase || "scene"}`;
    doc.execute(
      createNewSceneCommand({
        sceneId,
        name: opts.name,
        key,
        relPath: opts.relPath,
      }),
    );
    await fsRef.current.writeTextAtomic(
      joinPath(doc.state.projectDir, "assets.gen.ts"),
      generateAssetsGenTs(doc.state.manifest),
    );
    doc.setActiveScene(sceneId);
    setSelection(null);
    setActiveTab("scene");
  };

  const handleInstanceScene = (
    sourceSceneId: string,
    parentId: string,
    worldPos?: { x: number; y: number },
  ) => {
    if (!doc || !docState) return;
    const cycle = wouldCreateSceneCycle(
      docState.activeSceneId,
      sourceSceneId,
      docState.scenes,
    );
    if (cycle) {
      const readable = cycle.map((id) => docState.scenes[id]?.name ?? id).join(" → ");
      notification.error({
        message: i18n.t("scene.instance.cycleError", { cycle: readable }),
      });
      return;
    }
    const id = `inst_${nodeSeqRef.current++}`;
    const sourceName = docState.scenes[sourceSceneId]?.name ?? id;
    doc.execute(
      createAddSceneInstanceCommand(docState.activeSceneId, parentId, {
        id,
        type: "SceneInstance",
        name: sourceName,
        instanceOf: sourceSceneId,
        ...(worldPos
          ? { overrides: { root: { transform: { x: worldPos.x, y: worldPos.y } } } }
          : {}),
      }),
    );
    setSelection({ kind: "node", nodeId: id });
  };

  const activeScene = docState ? docState.scenes[docState.activeSceneId] ?? null : null;
  const selectedLocalNodeId = selection?.kind === "node" ? selection.nodeId : null;
  const selectedNode =
    activeScene && selectedLocalNodeId
      ? findSerializedNode(activeScene.root, selectedLocalNodeId)
      : null;

  const instanceInspection = useMemo(() => {
    if (!docState || !activeScene || !selection) return null;
    if (selection.kind === "instanceChild") {
      return resolveInstanceInspection(
        activeScene,
        selection.instanceNodeId,
        selection.relativePath,
        docState.scenes,
      );
    }
    if (selectedNode?.type === "SceneInstance") {
      return resolveInstanceInspection(
        activeScene,
        selectedNode.id,
        "root",
        docState.scenes,
      );
    }
    return null;
  }, [docState, activeScene, selection, selectedNode]);

  const projectedDiagnostics = useMemo(() => {
    if (!docState || !activeScene) {
      return {
        missingAssetNodeIds: [] as readonly string[],
        missingSceneInstanceNodeIds: [] as readonly string[],
        cyclicSceneInstanceNodeIds: [] as readonly string[],
      };
    }
    const res = projectSceneToSnapshot({
      manifest: docState.manifest,
      scene: activeScene,
      scenes: docState.scenes,
    });
    return {
      missingAssetNodeIds: res.missingAssetNodeIds,
      missingSceneInstanceNodeIds: res.missingSceneInstanceNodeIds,
      cyclicSceneInstanceNodeIds: res.cyclicSceneInstances.map((c) => c.nodeId),
    };
  }, [docState, activeScene]);

  return (
    <ConfigProvider theme={getAntdTheme(settings.theme)}>
      <Layout style={{ height: "100vh", width: "100vw", overflow: "hidden" }}>
        {!doc || !docState || !activeScene ? (
          <Content style={{ overflow: "auto" }}>
            <WelcomeScreen
              i18n={i18n}
              recentProjects={settings.recentProjects}
              onCreateProject={handleCreateProject}
              onOpenProject={handleOpenProject}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </Content>
        ) : (
          <>
            <Header
              style={{
                height: 52,
                lineHeight: "52px",
                padding: "0 16px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 16,
                borderBottom: "1px solid rgba(148,163,184,0.25)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 16, flex: 1, minWidth: 0 }}>
                <Text
                  strong
                  style={{
                    fontFamily: HEADING_FONT_FAMILY,
                    fontSize: 16,
                    whiteSpace: "nowrap",
                  }}
                >
                  {docState.manifest.name}
                  {doc.isDirty ? " *" : ""}
                </Text>

                <Menu
                  mode="horizontal"
                  disabledOverflow
                  selectedKeys={[activeTab]}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: "transparent",
                    borderBottom: "none",
                    lineHeight: "50px",
                  }}
                  onClick={({ key }) => {
                    setPlaying(false);
                    setActiveTab(key as ActiveTab);
                  }}
                  items={[
                    {
                      key: "scene",
                      icon: <AppstoreOutlined />,
                      label: i18n.t("nav.sceneEditor"),
                    },
                    {
                      key: "object",
                      icon: <PictureOutlined />,
                      label: i18n.t("nav.objectEditor"),
                    },
                    {
                      key: "files",
                      icon: <FolderOutlined />,
                      label: i18n.t("nav.files"),
                    },
                    {
                      key: "scripts",
                      icon: <CodeOutlined />,
                      label: i18n.t("nav.scripts"),
                    },
                    {
                      key: "project",
                      icon: <SlidersOutlined />,
                      label: i18n.t("nav.projectDetails"),
                    },
                  ]}
                />
              </div>

              <Space>
                <Select
                  size="small"
                  style={{ width: 170 }}
                  value={docState.activeSceneId}
                  options={Object.entries(docState.scenes).map(([id, s]) => ({
                    value: id,
                    label: s.name,
                  }))}
                  onChange={(sceneId) => handleOpenScene(sceneId)}
                />
                <Button
                  icon={<SaveOutlined />}
                  disabled={!doc.isDirty}
                  onClick={() => void handleSave()}
                >
                  {i18n.t("toolbar.save")}
                </Button>
                <Button
                  icon={<UndoOutlined />}
                  disabled={!doc.canUndo}
                  onClick={() => doc.undo()}
                />
                <Button
                  icon={<RedoOutlined />}
                  disabled={!doc.canRedo}
                  onClick={() => doc.redo()}
                />
                <Dropdown
                  menu={{
                    items: [
                      {
                        key: "web",
                        label: i18n.t("export.target.web"),
                        onClick: () => void handleExportWeb(),
                      },
                      {
                        key: "desktop",
                        label: i18n.t("export.target.desktop"),
                        onClick: () => void handleExportDesktop("desktop-installer"),
                      },
                      {
                        key: "steam",
                        label: i18n.t("export.target.steam"),
                        onClick: () => void handleExportDesktop("steam-portable"),
                      },
                    ],
                  }}
                >
                  <Button icon={<ExportOutlined />}>
                    {i18n.t("export.webButton")}
                  </Button>
                </Dropdown>
                <Button
                  type="primary"
                  icon={<PlayCircleOutlined />}
                  onClick={() => {
                    setScriptsStale(false);
                    setPlayKey((k) => k + 1);
                    setPlaying(true);
                  }}
                >
                  {i18n.t("toolbar.play")}
                </Button>
                <Button
                  icon={<SettingOutlined />}
                  onClick={() => setSettingsOpen(true)}
                />
              </Space>
            </Header>

            <Content style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
                {playing ? (
                  <PlayInEditorPanel
                    key={playKey}
                    i18n={i18n}
                    manifest={docState.manifest}
                    scenes={docState.scenes}
                    entrySceneId={docState.activeSceneId}
                    scripts={compiledScripts}
                    scriptsStale={scriptsStale}
                    onStop={() => setPlaying(false)}
                    onRestart={() => {
                      setScriptsStale(false);
                      setPlayKey((k) => k + 1);
                    }}
                  />
                ) : activeTab === "scene" ? (
                  <Splitter style={{ height: "100%" }}>
                    <Splitter.Panel defaultSize={290} min={275} max="40%">
                      <HierarchyPanel
                        i18n={i18n}
                        scene={activeScene}
                        scenes={docState.scenes}
                        selection={selection}
                        missingAssetNodeIds={projectedDiagnostics.missingAssetNodeIds}
                        missingSceneInstanceNodeIds={
                          projectedDiagnostics.missingSceneInstanceNodeIds
                        }
                        cyclicSceneInstanceNodeIds={
                          projectedDiagnostics.cyclicSceneInstanceNodeIds
                        }
                        onSelect={setSelection}
                        onAddNode={handleAddNode}
                        onDeleteNode={(id) => {
                          doc.execute(createDeleteNodeCommand(docState.activeSceneId, id));
                          setSelection(null);
                        }}
                        onReparentNode={(nodeId, newParentId, idx) => {
                          try {
                            doc.execute(
                              createReparentNodeCommand(
                                docState.activeSceneId,
                                nodeId,
                                newParentId,
                                idx,
                              ),
                            );
                          } catch (err) {
                            void message.warning(
                              err instanceof Error ? err.message : String(err),
                            );
                          }
                        }}
                        onDropScene={(sourceSceneId, parentId) =>
                          handleInstanceScene(sourceSceneId, parentId)
                        }
                      />
                    </Splitter.Panel>
                    <Splitter.Panel min={320}>
                      <SceneViewport
                        i18n={i18n}
                        manifest={docState.manifest}
                        scene={activeScene}
                        scenes={docState.scenes}
                        selectedNodeId={selectedLocalNodeId}
                        onSelectNode={(id) =>
                          setSelection(id ? { kind: "node", nodeId: id } : null)
                        }
                        onCommitTransform={(nodeId, patch) => {
                          const target = findSerializedNode(activeScene.root, nodeId);
                          if (target?.type === "SceneInstance") {
                            doc.execute(
                              createSetInstanceOverrideCommand(
                                docState.activeSceneId,
                                nodeId,
                                "root",
                                { transform: patch },
                                "Move SceneInstance",
                              ),
                            );
                          } else {
                            doc.execute(
                              createUpdateTransformCommand(docState.activeSceneId, nodeId, patch),
                            );
                          }
                        }}
                        onDropAsset={(assetId, worldX, worldY) => {
                          const id = `sprite_${nodeSeqRef.current++}`;
                          doc.execute(
                            createAddNodeCommand(docState.activeSceneId, activeScene.root.id, {
                              id,
                              type: "EntitySprite",
                              name: docState.manifest.assets[assetId]?.key ?? id,
                              assetId,
                              transform: { x: worldX, y: worldY },
                            }),
                          );
                          setSelection({ kind: "node", nodeId: id });
                        }}
                        onDropScene={(sourceSceneId, worldX, worldY) =>
                          handleInstanceScene(sourceSceneId, activeScene.root.id, {
                            x: worldX,
                            y: worldY,
                          })
                        }
                      />
                    </Splitter.Panel>
                    <Splitter.Panel defaultSize={320} min={240} max="45%">
                      <InspectorPanel
                        i18n={i18n}
                        manifest={docState.manifest}
                        node={selectedNode}
                        instanceInspection={instanceInspection}
                        onUpdateNode={(patch, label) => {
                          if (selectedLocalNodeId) {
                            doc.execute(
                              createUpdateNodeCommand(
                                docState.activeSceneId,
                                selectedLocalNodeId,
                                patch,
                                label,
                              ),
                            );
                          }
                        }}
                        onUpdateTransform={(patch) => {
                          if (selectedLocalNodeId) {
                            doc.execute(
                              createUpdateTransformCommand(
                                docState.activeSceneId,
                                selectedLocalNodeId,
                                patch,
                              ),
                            );
                          }
                        }}
                        onAttachScript={(binding) => {
                          if (selectedLocalNodeId) {
                            doc.execute(
                              createAttachScriptCommand(
                                docState.activeSceneId,
                                selectedLocalNodeId,
                                binding,
                              ),
                            );
                          }
                        }}
                        onDetachScript={(idx) => {
                          if (selectedLocalNodeId) {
                            doc.execute(
                              createDetachScriptCommand(
                                docState.activeSceneId,
                                selectedLocalNodeId,
                                idx,
                              ),
                            );
                          }
                        }}
                        onSetInstanceOverride={(patch, label) => {
                          if (instanceInspection) {
                            doc.execute(
                              createSetInstanceOverrideCommand(
                                docState.activeSceneId,
                                instanceInspection.instanceNodeId,
                                instanceInspection.relativePath,
                                patch,
                                label,
                              ),
                            );
                          }
                        }}
                        onRevertOverrideField={(fieldPath) => {
                          if (instanceInspection) {
                            doc.execute(
                              createRevertOverrideFieldCommand(
                                docState.activeSceneId,
                                instanceInspection.instanceNodeId,
                                instanceInspection.relativePath,
                                fieldPath,
                              ),
                            );
                          }
                        }}
                        onRevertAllOverrides={(relPath) => {
                          if (instanceInspection) {
                            doc.execute(
                              createRevertAllOverridesCommand(
                                docState.activeSceneId,
                                instanceInspection.instanceNodeId,
                                relPath,
                              ),
                            );
                          }
                        }}
                        onPruneStaleOverrides={() => {
                          if (instanceInspection) {
                            doc.execute(
                              createPruneStaleOverridesCommand(
                                docState.activeSceneId,
                                instanceInspection.instanceNodeId,
                              ),
                            );
                          }
                        }}
                        onOpenSourceScene={handleOpenScene}
                      />
                    </Splitter.Panel>
                  </Splitter>
                ) : activeTab === "object" ? (
                  <ObjectEditorPanel
                    i18n={i18n}
                    manifest={docState.manifest}
                    scene={activeScene}
                    selectedNodeId={selectedLocalNodeId}
                    onSelectNode={(id) =>
                      setSelection(id ? { kind: "node", nodeId: id } : null)
                    }
                    onUpdateNode={(nodeId, patch, label) =>
                      doc.execute(
                        createUpdateNodeCommand(docState.activeSceneId, nodeId, patch, label),
                      )
                    }
                    onSetSpritesheet={(nodeId, sheet) =>
                      doc.execute(
                        createSetSpritesheetCommand(docState.activeSceneId, nodeId, sheet),
                      )
                    }
                    onUpsertClip={(nodeId, clip) =>
                      doc.execute(
                        createUpsertAnimClipCommand(docState.activeSceneId, nodeId, clip),
                      )
                    }
                    onDeleteClip={(nodeId, clipName) =>
                      doc.execute(
                        createDeleteAnimClipCommand(docState.activeSceneId, nodeId, clipName),
                      )
                    }
                    onSetDefaultClip={(nodeId, clipName) =>
                      doc.execute(
                        createSetDefaultClipCommand(docState.activeSceneId, nodeId, clipName),
                      )
                    }
                    onSetNineSlice={(nodeId, ns) =>
                      doc.execute(createSetNineSliceCommand(docState.activeSceneId, nodeId, ns))
                    }
                    onUpsertTween={(nodeId, tw) =>
                      doc.execute(createUpsertTweenCommand(docState.activeSceneId, nodeId, tw))
                    }
                    onDeleteTween={(nodeId, twId) =>
                      doc.execute(createDeleteTweenCommand(docState.activeSceneId, nodeId, twId))
                    }
                    onUpsertSoundState={(nodeId, stateName, cfg) =>
                      doc.execute(
                        createUpsertSoundStateCommand(
                          docState.activeSceneId,
                          nodeId,
                          stateName,
                          cfg,
                        ),
                      )
                    }
                    onDeleteSoundState={(nodeId, stateName) =>
                      doc.execute(
                        createDeleteSoundStateCommand(docState.activeSceneId, nodeId, stateName),
                      )
                    }
                    onSetSoundInitialState={(nodeId, stateName) =>
                      doc.execute(
                        createSetSoundInitialStateCommand(
                          docState.activeSceneId,
                          nodeId,
                          stateName,
                        ),
                      )
                    }
                  />
                ) : activeTab === "files" && assetService ? (
                  <div style={{ overflow: "auto", height: "100%" }}>
                    <FileManagerPanel
                      i18n={i18n}
                      manifest={docState.manifest}
                      activeSceneId={docState.activeSceneId}
                      onOpenScene={handleOpenScene}
                      onCreateScene={handleCreateScene}
                      onImportAsset={async (opts) => {
                        try {
                          await assetService.importAsset(opts);
                        } catch (err) {
                          void message.error(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      onRenameMoveAsset={async (opts) => {
                        try {
                          await assetService.renameOrMoveAsset(opts);
                        } catch (err) {
                          void message.error(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      onGetReferences={(assetId) => assetService.getReferences(assetId)}
                      onDeleteAsset={async (assetId, force) => {
                        await assetService.deleteAsset(assetId, { force });
                      }}
                    />
                  </div>
                ) : activeTab === "scripts" && scriptService ? (
                  <div style={{ overflow: "auto", height: "100%" }}>
                    <ScriptsPanel
                      i18n={i18n}
                      manifest={docState.manifest}
                      diagnostics={diagnostics}
                      onCreateScript={async (opts) => {
                        try {
                          await scriptService.createScript(opts);
                          await scriptService.rebuildAll();
                        } catch (err) {
                          void message.error(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      onOpenExternal={async (relPath) => {
                        try {
                          await openInExternalEditor(
                            joinPath(docState.projectDir, relPath),
                            settings.externalEditorCommand,
                          );
                        } catch (err) {
                          void message.warning(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      onRebuild={async () => {
                        await scriptService.rebuildAll();
                      }}
                    />
                  </div>
                ) : (
                  <div style={{ overflow: "auto", height: "100%" }}>
                    <ProjectDetailsPanel
                      i18n={i18n}
                      manifest={docState.manifest}
                      onUpdateManifest={(next, label) =>
                        doc.execute(createUpdateManifestCommand(next, label))
                      }
                    />
                  </div>
                )}
            </Content>
          </>
        )}

        <SettingsModal
          open={settingsOpen}
          i18n={i18n}
          settings={settings}
          onChange={setSettings}
          onClose={() => setSettingsOpen(false)}
        />

        <Modal
          open={exportResult !== null}
          title={i18n.t("export.modalTitle")}
          footer={[
            <Button key="ok" type="primary" onClick={() => setExportResult(null)}>
              OK
            </Button>,
          ]}
          onCancel={() => setExportResult(null)}
        >
          {exportResult ? (
            <Space direction="vertical" size={10} style={{ width: "100%" }}>
              <Text>
                <strong>{i18n.t("export.outputDir")}:</strong> <Text code>{exportResult.outDir}</Text>
              </Text>
              <Space>
                <Tag color="blue">
                  {i18n.t("export.totalSize")}: {(exportResult.totalBytes / 1024).toFixed(2)} KB
                </Tag>
                <Tag color="green">
                  {i18n.t("export.filesWritten")}: {exportResult.files.length}
                </Tag>
                {exportResult.rapierExcluded ? (
                  <Tag color="purple">{i18n.t("export.rapierExcluded")}</Tag>
                ) : null}
              </Space>
              {exportResult.warnings.length > 0 ? (
                <Alert
                  type="warning"
                  showIcon
                  message={exportResult.warnings.join(" | ")}
                />
              ) : null}
              <List
                size="small"
                bordered
                dataSource={[...exportResult.files]}
                renderItem={(f) => (
                  <List.Item>
                    <Text code>{f.relativePath}</Text>
                    <Text type="secondary">{(f.bytes / 1024).toFixed(2)} KB</Text>
                  </List.Item>
                )}
              />
            </Space>
          ) : null}
        </Modal>
      </Layout>
    </ConfigProvider>
  );
}
