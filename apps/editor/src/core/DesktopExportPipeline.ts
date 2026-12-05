import type { ProjectManifest, SceneDocument } from "@tripleu/runtime";
import { dirName, joinPath, type ProjectFs } from "./ProjectFs.js";
import type { ScriptBuildBackend } from "./ScriptCompiler.js";
import { exportWebBundle, type ExportedFileRecord } from "./WebExportPipeline.js";

export type DesktopExportTarget = "desktop-installer" | "steam-portable";
export type DesktopOsTarget = "windows" | "linux" | "macos";

export interface DesktopExportOptions {
  readonly fs: ProjectFs;
  readonly projectDir: string;
  readonly manifest: ProjectManifest;
  readonly scenes: Readonly<Record<string, SceneDocument>>;
  readonly target: DesktopExportTarget;
  readonly osTargets?: readonly DesktopOsTarget[];
  readonly appIdentifier?: string;
  readonly steamAppId?: number;
  readonly outDir?: string;
  readonly scriptCompiler?: ScriptBuildBackend;
}

export interface DesktopExportResult {
  readonly target: DesktopExportTarget;
  readonly outDir: string;
  readonly webDir: string;
  readonly files: readonly ExportedFileRecord[];
  readonly totalBytes: number;
  readonly rapierExcluded: boolean;
  readonly warnings: readonly string[];
}

export function sanitizeAppIdentifier(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 32);
  return `com.tripleu.${slug || "game"}`;
}

function sanitizeCrateName(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  if (!slug || /^[0-9]/.test(slug)) {
    return `tripleu_${slug || "game"}`;
  }
  return slug;
}

export function generateTauriRunnerConfig(
  manifest: ProjectManifest,
  identifier: string,
  osTargets: readonly DesktopOsTarget[],
  portable = false,
): string {
  const bundleTargets: string[] = [];
  if (!portable) {
    if (osTargets.includes("windows")) bundleTargets.push("msi", "nsis");
    if (osTargets.includes("linux")) bundleTargets.push("appimage", "deb");
    if (osTargets.includes("macos")) bundleTargets.push("dmg");
  }

  const config = {
    $schema: "https://schema.tauri.app/config/2",
    productName: manifest.name,
    version: "1.0.0",
    identifier,
    build: {
      frontendDist: "../web",
    },
    app: {
      windows: [
        {
          title: manifest.name,
          width: manifest.settings.viewport.width,
          height: manifest.settings.viewport.height,
          resizable: true,
          fullscreen: false,
        },
      ],
      security: {
        csp: null,
      },
    },
    bundle: {
      active: !portable,
      targets: portable ? [] : bundleTargets,
    },
  };

  return `${JSON.stringify(config, null, 2)}\n`;
}

export function generateTauriRunnerCargoToml(manifest: ProjectManifest): string {
  const crateName = sanitizeCrateName(manifest.name);
  return `[package]
name = "${crateName}"
version = "1.0.0"
edition = "2021"
description = "${manifest.name.replace(/"/g, '\\"')} — TripleU Tauri v2 Game Runner"

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
`;
}

export function generateTauriRunnerMainRs(): string {
  return `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running TripleU game runner");
}
`;
}

export function generateCrossOsCiWorkflow(
  manifest: ProjectManifest,
  osTargets: readonly DesktopOsTarget[],
): string {
  const matrixEntries: string[] = [];
  if (osTargets.includes("windows")) {
    matrixEntries.push('          - { platform: "windows-latest", args: "--bundles msi,nsis" }');
  }
  if (osTargets.includes("linux")) {
    matrixEntries.push('          - { platform: "ubuntu-22.04", args: "--bundles appimage,deb" }');
  }
  if (osTargets.includes("macos")) {
    matrixEntries.push('          - { platform: "macos-latest", args: "--bundles dmg" }');
  }

  return `name: Release Desktop (${manifest.name})

on:
  workflow_dispatch:
  push:
    tags:
      - "v*"

jobs:
  build-desktop:
    permissions:
      contents: write
    strategy:
      fail-fast: false
      matrix:
        include:
${matrixEntries.join("\n")}
    runs-on: \${{ matrix.platform }}
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - name: Install Linux WebKitGTK dependencies
        if: matrix.platform == 'ubuntu-22.04'
        run: |
          sudo apt-get update
          sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
      - uses: tauri-apps/tauri-action@v0
        with:
          tauriScript: npx @tauri-apps/cli
          args: \${{ matrix.args }}
`;
}

export function generateSteamPipeVdf(
  manifest: ProjectManifest,
  steamAppId: number,
): { readonly appBuildVdf: string; readonly depotBuildVdf: string } {
  if (!Number.isInteger(steamAppId) || steamAppId <= 0) {
    throw new RangeError(
      `steamAppId must be a positive integer, received ${String(steamAppId)}`,
    );
  }
  const depotId = steamAppId + 1;
  const appBuildVdf = `"appbuild"
{
  "appid" "${steamAppId}"
  "desc" "${manifest.name.replace(/"/g, '\\"')} — TripleU Portable Build"
  "buildoutput" "./output/"
  "contentroot" "../"
  "depots"
  {
    "${depotId}" "./depot_build.vdf"
  }
}
`;
  const depotBuildVdf = `"DepotBuildConfig"
{
  "DepotID" "${depotId}"
  "FileMapping"
  {
    "LocalPath" "*"
    "DepotPath" "."
    "recursive" "1"
  }
  "FileExclusion" "*.pdb"
  "FileExclusion" "steampipe/*"
}
`;
  return { appBuildVdf, depotBuildVdf };
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export async function exportDesktopBundle(
  options: DesktopExportOptions,
): Promise<DesktopExportResult> {
  const { fs, projectDir, manifest, scenes, target, scriptCompiler } = options;
  const osTargets = options.osTargets ?? (["windows", "linux", "macos"] as const);
  if (osTargets.length === 0) {
    throw new RangeError("At least one OS target is required");
  }

  const steamAppId = options.steamAppId ?? 480;
  if (target === "steam-portable" && (!Number.isInteger(steamAppId) || steamAppId <= 0)) {
    throw new RangeError(
      `steamAppId must be a positive integer, received ${String(steamAppId)}`,
    );
  }

  const outDir =
    options.outDir ??
    joinPath(
      projectDir,
      target === "steam-portable" ? "dist/steam-portable" : "dist/desktop",
    );
  const webDir = joinPath(outDir, "web");
  await fs.mkdir(outDir);

  // 1. Always generate universal static web bundle first (ADR-006)
  const webResult = await exportWebBundle({
    fs,
    projectDir,
    manifest,
    scenes,
    outDir: webDir,
    ...(scriptCompiler ? { scriptCompiler } : {}),
  });

  const files: ExportedFileRecord[] = webResult.files.map((f) => ({
    relativePath: `web/${f.relativePath}`,
    bytes: f.bytes,
  }));

  const writeTextFile = async (relPath: string, content: string): Promise<void> => {
    const dest = joinPath(outDir, relPath);
    await fs.mkdir(dirName(dest));
    await fs.writeTextAtomic(dest, content);
    files.push({ relativePath: relPath, bytes: utf8ByteLength(content) });
  };

  const identifier = options.appIdentifier ?? sanitizeAppIdentifier(manifest.name);
  const portable = target === "steam-portable";

  // 2. Thin Tauri v2 Game Runner scaffold
  await writeTextFile(
    "package.json",
    `${JSON.stringify(
      {
        name: sanitizeCrateName(manifest.name),
        version: "1.0.0",
        private: true,
        scripts: {
          "tauri:build": portable ? "tauri build --no-bundle" : "tauri build",
        },
        devDependencies: {
          "@tauri-apps/cli": "^2.2.0",
        },
      },
      null,
      2,
    )}\n`,
  );
  await writeTextFile("src-tauri/Cargo.toml", generateTauriRunnerCargoToml(manifest));
  await writeTextFile(
    "src-tauri/tauri.conf.json",
    generateTauriRunnerConfig(manifest, identifier, osTargets, portable),
  );
  await writeTextFile("src-tauri/src/main.rs", generateTauriRunnerMainRs());
  await writeTextFile("src-tauri/build.rs", "fn main() {\n    tauri_build::build();\n}\n");

  if (target === "desktop-installer") {
    await writeTextFile(
      ".github/workflows/release-desktop.yml",
      generateCrossOsCiWorkflow(manifest, osTargets),
    );
  } else {
    const { appBuildVdf, depotBuildVdf } = generateSteamPipeVdf(manifest, steamAppId);
    await writeTextFile("steam_appid.txt", `${steamAppId}\n`);
    await writeTextFile("steampipe/app_build.vdf", appBuildVdf);
    await writeTextFile("steampipe/depot_build.vdf", depotBuildVdf);
    await writeTextFile(
      "README-STEAMPIPE.md",
      `# ${manifest.name} — Steam-Ready Portable Export

1. Build the unpacked portable executable on your target OS:
   \`npx @tauri-apps/cli build --no-bundle\`
2. Copy the generated executable from \`src-tauri/target/release/\` into this folder.
3. Replace \`steam_appid.txt\` and \`steampipe/app_build.vdf\` with your Steam AppID & DepotID.
4. Upload with SteamPipe:
   \`steamcmd +login <user> +run_app_build ./steampipe/app_build.vdf +quit\`
`,
    );
  }

  files.sort((a, b) =>
    a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
  );
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);

  return {
    target,
    outDir,
    webDir,
    files,
    totalBytes,
    rapierExcluded: webResult.rapierExcluded,
    warnings: webResult.warnings,
  };
}
