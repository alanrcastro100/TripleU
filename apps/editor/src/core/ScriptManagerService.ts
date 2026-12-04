import type { ProjectManifest } from "@tripleu/runtime";
import type { EditorDocument } from "./EditorDocument.js";
import { joinPath, type ProjectFs } from "./ProjectFs.js";
import {
  checkScriptDeterminism,
  generateScriptTemplate,
  type CompiledScriptsResult,
  type ScriptBuildBackend,
  type ScriptDiagnostic,
} from "./ScriptCompiler.js";
import { deriveUniqueAssetKey, generateAssetsGenTs } from "./assets-gen.js";

export interface CreateScriptOptions {
  readonly className: string;
  readonly relPath: string;
  readonly uuid?: string;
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

export class ScriptManagerService {
  private _lastResult: CompiledScriptsResult | null = null;
  private buildSeq = 0;
  private readonly listeners = new Set<(result: CompiledScriptsResult) => void>();

  constructor(
    private readonly fs: ProjectFs,
    private readonly doc: EditorDocument,
    private readonly compiler: ScriptBuildBackend,
  ) {}

  get lastResult(): CompiledScriptsResult | null {
    return this._lastResult;
  }

  async createScript(
    options: CreateScriptOptions,
  ): Promise<{ readonly scriptId: string; readonly relPath: string }> {
    const template = generateScriptTemplate(options.className);
    const relPath = options.relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const { projectDir, manifest } = this.doc.state;
    const fullPath = joinPath(projectDir, relPath);

    if (await this.fs.exists(fullPath)) {
      throw new Error(`Script file already exists at "${relPath}"`);
    }

    const existingKeys = new Set<string>([
      ...Object.values(manifest.assets).map((e) => e.key),
      ...Object.values(manifest.scenes).map((e) => e.key),
      ...Object.values(manifest.scripts).map((e) => e.key),
    ]);
    const key = deriveUniqueAssetKey("scripts", options.className, existingKeys);
    const scriptId = options.uuid ?? generateUuid();

    await this.fs.writeTextAtomic(fullPath, template);

    const prevManifest = manifest;
    const nextManifest: ProjectManifest = {
      ...manifest,
      scripts: {
        ...manifest.scripts,
        [scriptId]: { key, path: relPath },
      },
    };

    this.doc.execute({
      label: `Create script ${options.className}`,
      apply: (s) => ({ ...s, manifest: nextManifest, dirtyManifest: true }),
      revert: (s) => ({ ...s, manifest: prevManifest, dirtyManifest: true }),
    });

    await this.fs.writeTextAtomic(
      joinPath(projectDir, "assets.gen.ts"),
      generateAssetsGenTs(nextManifest),
    );

    return { scriptId, relPath };
  }

  async rebuildAll(): Promise<CompiledScriptsResult> {
    const { projectDir, manifest } = this.doc.state;
    const determinismDiagnostics: ScriptDiagnostic[] = [];

    for (const entry of Object.values(manifest.scripts)) {
      const fullPath = joinPath(projectDir, entry.path);
      if (await this.fs.exists(fullPath)) {
        const source = await this.fs.readText(fullPath);
        determinismDiagnostics.push(...checkScriptDeterminism(entry.path, source));
      } else {
        determinismDiagnostics.push({
          file: entry.path,
          line: 1,
          column: 1,
          severity: "error",
          code: "TRIPLEU_MISSING_SCRIPT_FILE",
          message: `Script file "${entry.path}" not found on disk.`,
        });
      }
    }

    const buildId = ++this.buildSeq;
    if (determinismDiagnostics.some((d) => d.severity === "error")) {
      const failed: CompiledScriptsResult = {
        ok: false,
        bundleCode: null,
        diagnostics: determinismDiagnostics,
        buildId,
      };
      this._lastResult = failed;
      this.notify(failed);
      return failed;
    }

    const compiled = await this.compiler.compile(projectDir, manifest.scripts);
    const merged: CompiledScriptsResult = {
      ...compiled,
      buildId,
      diagnostics: [...determinismDiagnostics, ...compiled.diagnostics],
    };
    this._lastResult = merged;
    this.notify(merged);
    return merged;
  }

  onBuildComplete(listener: (result: CompiledScriptsResult) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(result: CompiledScriptsResult): void {
    for (const listener of [...this.listeners]) {
      listener(result);
    }
  }
}
