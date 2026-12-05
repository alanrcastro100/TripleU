import { MissingAssetError, parseProjectManifest, parseSceneDocument } from "@tripleu/runtime";
import { describe, expect, it } from "vitest";
import { MemoryProjectFs } from "./ProjectFs.js";
import {
  exportWebBundle,
  generateWebBootstrapJs,
  generateWebIndexHtml,
  stripEditorMetadata,
} from "./WebExportPipeline.js";

const TEX_PLAYER = "3f0c4d2e-1111-4a2b-8c3d-000000000001";
const SCRIPT_PLAYER = "e3c7d2a4-0d5f-4e33-b04c-333333333301";
const SCENE_MAIN = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";

function makeManifest(adapter: "none" | "simple" | "rapier" = "simple") {
  return parseProjectManifest({
    formatVersion: 1,
    name: "Star Runner",
    seed: 99,
    entrySceneId: SCENE_MAIN,
    settings: {
      tickRate: 60,
      maxCatchUpTicks: 5,
      viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
      physics: { adapter },
    },
    assets: {
      [TEX_PLAYER]: { key: "textures.player", type: "texture", path: "art/player.png" },
    },
    scenes: {
      [SCENE_MAIN]: { key: "scenes.main", path: "scenes/main.u3scene.json" },
    },
    scripts: {
      [SCRIPT_PLAYER]: { key: "scripts.player", path: "scripts/player.ts" },
    },
  });
}

function makeScene() {
  return parseSceneDocument({
    formatVersion: 1,
    id: SCENE_MAIN,
    name: "Main",
    root: {
      id: "root",
      type: "Scene",
      editor: { expanded: true },
      children: [
        {
          id: "player",
          type: "EntitySprite",
          assetId: TEX_PLAYER,
          editor: { locked: true },
        },
      ],
    },
  });
}

describe("WebExportPipeline", () => {
  it("strips editor metadata recursively from SceneDocument", () => {
    const stripped = stripEditorMetadata(makeScene());
    expect(stripped.root.editor).toBeUndefined();
    expect(stripped.root.children?.[0]?.editor).toBeUndefined();
    expect(stripped.root.children?.[0]?.assetId).toBe(TEX_PLAYER);
  });

  it("generates conditional physics adapter imports with zero unused adapters", () => {
    const jsNone = generateWebBootstrapJs(makeManifest("none"));
    expect(jsNone).toContain("NullPhysicsAdapter");
    expect(jsNone).not.toContain("SimplePhysicsAdapter");
    expect(jsNone).not.toContain("rapier");

    const jsSimple = generateWebBootstrapJs(makeManifest("simple"));
    expect(jsSimple).toContain("SimplePhysicsAdapter");
    expect(jsSimple).not.toContain("rapier");

    const jsRapier = generateWebBootstrapJs(makeManifest("rapier"));
    expect(jsRapier).toContain("@tripleu/physics-rapier");
    expect(jsRapier).toContain("await RapierPhysicsAdapter.create()");
    expect(jsRapier).not.toContain("SimplePhysicsAdapter");

    const html = generateWebIndexHtml(makeManifest("simple"));
    expect(html).toContain("touch-action: none");
    expect(html).toContain("viewport-fit=cover");
    expect(html).toContain('./main.js');
  });

  it("exports standalone dist/web/ bundle with assets, stripped scenes, and compiled scripts", async () => {
    const fs = new MemoryProjectFs({
      "/proj/art/player.png": new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]),
    });

    const result = await exportWebBundle({
      fs,
      projectDir: "/proj",
      manifest: makeManifest("simple"),
      scenes: { [SCENE_MAIN]: makeScene() },
      scriptCompiler: {
        async compile() {
          return {
            ok: true,
            bundleCode: "export const scripts = {};",
            diagnostics: [],
            buildId: 1,
          };
        },
      },
    });

    expect(result.outDir).toBe("/proj/dist/web");
    expect(result.rapierExcluded).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.files.map((f) => f.relativePath)).toEqual([
      "art/player.png",
      "index.html",
      "main.js",
      "project.u3proj",
      "scenes/main.u3scene.json",
      "scripts.bundle.js",
    ]);

    const exportedScene = JSON.parse(await fs.readText("/proj/dist/web/scenes/main.u3scene.json"));
    expect(exportedScene.root.editor).toBeUndefined();
    expect(exportedScene.root.children[0].editor).toBeUndefined();
    expect(await fs.readText("/proj/dist/web/main.js")).toContain("./scripts.bundle.js");
  });

  it("fails loudly on missing entrySceneId or script compile errors", async () => {
    const fs = new MemoryProjectFs();
    await expect(
      exportWebBundle({
        fs,
        projectDir: "/proj",
        manifest: makeManifest("none"),
        scenes: {},
      }),
    ).rejects.toThrow(MissingAssetError);

    await expect(
      exportWebBundle({
        fs,
        projectDir: "/proj",
        manifest: makeManifest("none"),
        scenes: { [SCENE_MAIN]: makeScene() },
        scriptCompiler: {
          async compile() {
            return {
              ok: false,
              bundleCode: null,
              diagnostics: [
                {
                  file: "scripts/player.ts",
                  line: 3,
                  column: 1,
                  severity: "error",
                  code: "DET001",
                  message: "Math.random is forbidden",
                },
              ],
              buildId: 1,
            };
          },
        },
      }),
    ).rejects.toThrow("Web export aborted");
  });
});
