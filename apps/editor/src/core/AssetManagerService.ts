import type { AssetEntry, AssetType, ProjectManifest } from "@tripleu/runtime";
import type { EditorDocument } from "./EditorDocument.js";
import { joinPath, normalizePath, type ProjectFs } from "./ProjectFs.js";
import { findAssetReferences, type AssetReference } from "./asset-references.js";
import {
  assertValidAssetKey,
  deriveUniqueAssetKey,
  generateAssetsGenTs,
} from "./assets-gen.js";

export interface ImportAssetOptions {
  readonly sourcePath?: string;
  readonly content?: Uint8Array;
  readonly targetRelPath: string;
  readonly type: AssetType;
  readonly key?: string;
  readonly uuid?: string;
}

export function inferAssetTypeFromFilename(filename: string): AssetType {
  const lower = filename.toLowerCase();
  if (
    lower.endsWith(".ogg") ||
    lower.endsWith(".wav") ||
    lower.endsWith(".mp3") ||
    lower.endsWith(".flac") ||
    lower.endsWith(".m4a")
  ) {
    return "audio";
  }
  if (lower.endsWith(".fnt")) {
    return "bitmapFont";
  }
  if (
    lower.endsWith(".ttf") ||
    lower.endsWith(".otf") ||
    lower.endsWith(".woff") ||
    lower.endsWith(".woff2")
  ) {
    return "font";
  }
  return "texture";
}

export interface RenameMoveAssetOptions {
  readonly assetId: string;
  readonly newRelPath: string;
  readonly newKey?: string;
}

export interface DeleteAssetResult {
  readonly deleted: boolean;
  readonly references: readonly AssetReference[];
}

function categoryForAssetType(
  type: AssetType,
): "textures" | "audio" | "fonts" {
  if (type === "texture") return "textures";
  if (type === "audio") return "audio";
  return "fonts";
}

function collectAllKeys(manifest: ProjectManifest, excludeAssetId?: string): Set<string> {
  const keys = new Set<string>();
  for (const [id, entry] of Object.entries(manifest.assets)) {
    if (id !== excludeAssetId) keys.add(entry.key);
  }
  for (const entry of Object.values(manifest.scenes)) {
    keys.add(entry.key);
  }
  for (const entry of Object.values(manifest.scripts)) {
    keys.add(entry.key);
  }
  return keys;
}

function assertNoKeyConflict(key: string, existingKeys: ReadonlySet<string>): void {
  assertValidAssetKey(key);
  if (existingKeys.has(key)) {
    throw new Error(`Duplicate asset key "${key}"`);
  }
  for (const other of existingKeys) {
    if (other.startsWith(`${key}.`) || key.startsWith(`${other}.`)) {
      throw new Error(`Asset key "${key}" conflicts with existing key "${other}"`);
    }
  }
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

export class AssetManagerService {
  constructor(
    private readonly fs: ProjectFs,
    private readonly doc: EditorDocument,
  ) {}

  async importAsset(
    options: ImportAssetOptions,
  ): Promise<{ readonly assetId: string; readonly entry: AssetEntry }> {
    const { projectDir, manifest } = this.doc.state;
    const relPath = options.targetRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const existingKeys = collectAllKeys(manifest);

    const key =
      options.key ??
      deriveUniqueAssetKey(categoryForAssetType(options.type), relPath, existingKeys);
    assertNoKeyConflict(key, existingKeys);

    const destFullPath = joinPath(projectDir, relPath);
    if (options.content !== undefined) {
      await this.fs.writeBinary(destFullPath, options.content);
    } else if (options.sourcePath) {
      if (normalizePath(options.sourcePath) !== normalizePath(destFullPath)) {
        await this.fs.copyFile(options.sourcePath, destFullPath);
      }
    } else {
      throw new Error("importAsset requires either content bytes or a sourcePath");
    }

    const assetId = options.uuid ?? generateUuid();
    const entry: AssetEntry = {
      key,
      type: options.type,
      path: relPath,
    };

    const prevManifest = manifest;
    const nextManifest: ProjectManifest = {
      ...manifest,
      assets: {
        ...manifest.assets,
        [assetId]: entry,
      },
    };

    this.doc.execute({
      label: `Import asset ${key}`,
      apply: (s) => ({ ...s, manifest: nextManifest, dirtyManifest: true }),
      revert: (s) => ({ ...s, manifest: prevManifest, dirtyManifest: true }),
    });

    await this.syncAssetsGen();
    return { assetId, entry };
  }

  async renameOrMoveAsset(options: RenameMoveAssetOptions): Promise<AssetEntry> {
    const { projectDir, manifest } = this.doc.state;
    const current = manifest.assets[options.assetId];
    if (!current) {
      throw new Error(`Asset not found in manifest: "${options.assetId}"`);
    }

    const newRelPath = options.newRelPath.replace(/\\/g, "/").replace(/^\/+/, "");
    for (const [otherId, otherEntry] of Object.entries(manifest.assets)) {
      if (otherId !== options.assetId && otherEntry.path === newRelPath) {
        throw new Error(`Target path "${newRelPath}" is already used by asset "${otherId}"`);
      }
    }

    const nextKey = options.newKey ?? current.key;
    if (nextKey !== current.key) {
      const existingKeys = collectAllKeys(manifest, options.assetId);
      assertNoKeyConflict(nextKey, existingKeys);
    }

    const oldFullPath = joinPath(projectDir, current.path);
    const newFullPath = joinPath(projectDir, newRelPath);
    if (oldFullPath !== newFullPath && (await this.fs.exists(oldFullPath))) {
      await this.fs.moveFile(oldFullPath, newFullPath);
    }

    const updated: AssetEntry = {
      ...current,
      path: newRelPath,
      key: nextKey,
    };

    const prevManifest = manifest;
    const nextManifest: ProjectManifest = {
      ...manifest,
      assets: {
        ...manifest.assets,
        [options.assetId]: updated,
      },
    };

    this.doc.execute({
      label: `Move/rename asset ${current.key}`,
      apply: (s) => ({ ...s, manifest: nextManifest, dirtyManifest: true }),
      revert: (s) => ({ ...s, manifest: prevManifest, dirtyManifest: true }),
    });

    await this.syncAssetsGen();
    return updated;
  }

  getReferences(assetId: string): readonly AssetReference[] {
    return findAssetReferences(assetId, this.doc.state.scenes);
  }

  async deleteAsset(
    assetId: string,
    opts?: { readonly force?: boolean; readonly removeFile?: boolean },
  ): Promise<DeleteAssetResult> {
    const { projectDir, manifest } = this.doc.state;
    const current = manifest.assets[assetId];
    if (!current) {
      throw new Error(`Asset not found in manifest: "${assetId}"`);
    }

    const references = this.getReferences(assetId);
    if (references.length > 0 && !opts?.force) {
      return { deleted: false, references };
    }

    if (opts?.removeFile) {
      const fullPath = joinPath(projectDir, current.path);
      if (await this.fs.exists(fullPath)) {
        await this.fs.removeFile(fullPath);
      }
    }

    const prevManifest = manifest;
    const nextAssets = { ...manifest.assets };
    delete nextAssets[assetId];
    const nextManifest: ProjectManifest = {
      ...manifest,
      assets: nextAssets,
    };

    this.doc.execute({
      label: `Delete asset ${current.key}`,
      apply: (s) => ({ ...s, manifest: nextManifest, dirtyManifest: true }),
      revert: (s) => ({ ...s, manifest: prevManifest, dirtyManifest: true }),
    });

    await this.syncAssetsGen();
    return { deleted: true, references };
  }

  async syncAssetsGen(): Promise<void> {
    const { projectDir, manifest } = this.doc.state;
    await this.fs.writeTextAtomic(
      joinPath(projectDir, "assets.gen.ts"),
      generateAssetsGenTs(manifest),
    );
  }
}
