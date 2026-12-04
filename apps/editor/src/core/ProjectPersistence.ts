import {
  DEFAULT_AUDIO_BUSES,
  parseProjectManifest,
  parseSceneDocument,
  type ProjectManifest,
  type SceneDocument,
  type ViewportConfig,
} from "@tripleu/runtime";
import { EditorDocument } from "./EditorDocument.js";
import { dirName, joinPath, type ProjectFs } from "./ProjectFs.js";
import { generateAssetsGenTs } from "./assets-gen.js";

export interface CreateProjectOptions {
  readonly projectDir: string;
  readonly name: string;
  readonly tickRate?: number;
  readonly viewport?: ViewportConfig;
  readonly seed?: number;
}

const DEFAULT_SCRIPT_TSCONFIG = `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["scripts/**/*.ts", "assets.gen.ts"]
}
`;

function formatJson(obj: unknown): string {
  return `${JSON.stringify(obj, null, 2)}\n`;
}

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export class ProjectPersistence {
  constructor(private readonly fs: ProjectFs) {}

  async createProject(options: CreateProjectOptions): Promise<EditorDocument> {
    const manifestPath = joinPath(options.projectDir, "project.u3proj");
    if (await this.fs.exists(manifestPath)) {
      throw new Error(`Project already exists in target directory: "${options.projectDir}"`);
    }

    const entrySceneId = generateUuid();
    const viewport: ViewportConfig = options.viewport ?? {
      width: 1280,
      height: 720,
      scaleMode: "letterbox",
      pixelArt: false,
    };

    const manifest: ProjectManifest = parseProjectManifest({
      formatVersion: 1,
      name: options.name,
      seed: options.seed ?? Math.floor(Date.now() % 2147483647),
      entrySceneId,
      settings: {
        tickRate: options.tickRate ?? 60,
        maxCatchUpTicks: 5,
        viewport,
        physics: { adapter: "simple" },
        audio: { buses: DEFAULT_AUDIO_BUSES },
        export: { targets: ["web"] },
      },
      assets: {},
      scenes: {
        [entrySceneId]: {
          key: "scenes.main",
          path: "scenes/main.u3scene.json",
        },
      },
      scripts: {},
    });

    const entryScene: SceneDocument = parseSceneDocument({
      formatVersion: 1,
      id: entrySceneId,
      name: "Main",
      root: {
        id: "root",
        type: "Scene",
        name: "Main",
        children: [
          {
            id: "cam_main",
            type: "Camera",
            name: "MainCamera",
            transform: {
              x: viewport.width * 0.5,
              y: viewport.height * 0.5,
              rotation: 0,
              scaleX: 1,
              scaleY: 1,
              skewX: 0,
              skewY: 0,
              anchorX: 0.5,
              anchorY: 0.5,
              pivotX: 0,
              pivotY: 0,
            },
            zoom: 1,
            active: true,
          },
        ],
      },
    });

    await this.fs.mkdir(options.projectDir);
    await this.fs.mkdir(joinPath(options.projectDir, "scenes"));
    await this.fs.mkdir(joinPath(options.projectDir, "scripts"));
    await this.fs.mkdir(joinPath(options.projectDir, "assets"));

    await this.fs.writeTextAtomic(manifestPath, formatJson(manifest));
    await this.fs.writeTextAtomic(
      joinPath(options.projectDir, "scenes/main.u3scene.json"),
      formatJson(entryScene),
    );
    await this.fs.writeTextAtomic(
      joinPath(options.projectDir, "assets.gen.ts"),
      generateAssetsGenTs(manifest),
    );
    await this.fs.writeTextAtomic(
      joinPath(options.projectDir, "tsconfig.json"),
      DEFAULT_SCRIPT_TSCONFIG,
    );

    return new EditorDocument({
      projectDir: options.projectDir,
      manifestPath,
      manifest,
      scenes: { [entrySceneId]: entryScene },
      activeSceneId: entrySceneId,
      dirtyManifest: false,
      dirtySceneIds: [],
    });
  }

  async openProject(manifestPath: string): Promise<EditorDocument> {
    const rawManifest = JSON.parse(await this.fs.readText(manifestPath)) as unknown;
    const manifest = parseProjectManifest(rawManifest);
    const projectDir = dirName(manifestPath);

    const scenes: Record<string, SceneDocument> = {};
    for (const [sceneId, entry] of Object.entries(manifest.scenes)) {
      const fullPath = joinPath(projectDir, entry.path);
      if (!(await this.fs.exists(fullPath))) {
        throw new Error(`Missing scene file "${entry.path}" for sceneId "${sceneId}"`);
      }
      const rawScene = JSON.parse(await this.fs.readText(fullPath)) as unknown;
      scenes[sceneId] = parseSceneDocument(rawScene);
    }

    const activeSceneId = scenes[manifest.entrySceneId]
      ? manifest.entrySceneId
      : Object.keys(scenes)[0]!;

    return new EditorDocument({
      projectDir,
      manifestPath,
      manifest,
      scenes,
      activeSceneId,
      dirtyManifest: false,
      dirtySceneIds: [],
    });
  }

  async saveProject(doc: EditorDocument): Promise<void> {
    const { projectDir, manifestPath, manifest, scenes, dirtyManifest, dirtySceneIds } =
      doc.state;

    if (dirtyManifest) {
      await this.fs.writeTextAtomic(manifestPath, formatJson(manifest));
      await this.fs.writeTextAtomic(
        joinPath(projectDir, "assets.gen.ts"),
        generateAssetsGenTs(manifest),
      );
    }

    for (const sceneId of dirtySceneIds) {
      const scene = scenes[sceneId];
      const entry = manifest.scenes[sceneId];
      if (!scene || !entry) continue;
      await this.fs.writeTextAtomic(joinPath(projectDir, entry.path), formatJson(scene));
    }

    doc.markSaved();
  }

  async writeAutosaveBackup(
    doc: EditorDocument,
    retentionCount: number,
    timestampIso?: string,
  ): Promise<string> {
    const { projectDir, manifest, scenes } = doc.state;
    const stamp =
      timestampIso ??
      new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);

    const backupsRoot = joinPath(projectDir, ".tripleu-backups");
    const backupDir = joinPath(backupsRoot, stamp);
    await this.fs.mkdir(backupDir);

    await this.fs.writeTextAtomic(
      joinPath(backupDir, "project.u3proj"),
      formatJson(manifest),
    );
    for (const [sceneId, scene] of Object.entries(scenes)) {
      await this.fs.writeTextAtomic(
        joinPath(backupDir, `${sceneId}.u3scene.json`),
        formatJson(scene),
      );
    }

    // Prune oldest backups beyond retentionCount
    const keep = Math.max(1, Math.min(50, Math.round(retentionCount)));
    const existing = [...(await this.fs.listDir(backupsRoot))].sort();
    while (existing.length > keep) {
      const oldest = existing.shift()!;
      await this.fs.removeFile(joinPath(backupsRoot, oldest));
    }

    return backupDir;
  }
}
