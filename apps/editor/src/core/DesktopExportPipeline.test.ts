import { parseProjectManifest, parseSceneDocument } from "@tripleu/runtime";
import { describe, expect, it } from "vitest";
import {
  exportDesktopBundle,
  sanitizeAppIdentifier,
} from "./DesktopExportPipeline.js";
import { MemoryProjectFs } from "./ProjectFs.js";

const SCENE_MAIN = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";

function makeFixture() {
  const manifest = parseProjectManifest({
    formatVersion: 1,
    name: "Starter Game!",
    seed: 1,
    entrySceneId: SCENE_MAIN,
    settings: {
      tickRate: 60,
      maxCatchUpTicks: 5,
      viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
      physics: { adapter: "simple" },
    },
    assets: {},
    scenes: {
      [SCENE_MAIN]: { key: "scenes.main", path: "scenes/main.u3scene.json" },
    },
    scripts: {},
  });
  const scene = parseSceneDocument({
    formatVersion: 1,
    id: SCENE_MAIN,
    name: "Main",
    root: { id: "root", type: "Scene", children: [] },
  });
  return { manifest, scenes: { [SCENE_MAIN]: scene } };
}

describe("DesktopExportPipeline", () => {
  it("sanitizes reverse-DNS app identifiers cleanly", () => {
    expect(sanitizeAppIdentifier("Starter Game!")).toBe("com.tripleu.startergame");
    expect(sanitizeAppIdentifier("!!!")).toBe("com.tripleu.game");
  });

  it("exports Tauri v2 desktop-installer bundle with cross-OS CI matrix and zero Rapier", async () => {
    const fs = new MemoryProjectFs();
    const { manifest, scenes } = makeFixture();

    const result = await exportDesktopBundle({
      fs,
      projectDir: "/proj",
      manifest,
      scenes,
      target: "desktop-installer",
    });

    expect(result.outDir).toBe("/proj/dist/desktop");
    expect(result.rapierExcluded).toBe(true);
    const paths = result.files.map((f) => f.relativePath);
    expect(paths).toContain("web/index.html");
    expect(paths).toContain("web/main.js");
    expect(paths).toContain("src-tauri/Cargo.toml");
    expect(paths).toContain("src-tauri/tauri.conf.json");
    expect(paths).toContain("src-tauri/src/main.rs");
    expect(paths).toContain(".github/workflows/release-desktop.yml");

    const tauriConf = JSON.parse(await fs.readText("/proj/dist/desktop/src-tauri/tauri.conf.json"));
    expect(tauriConf.identifier).toBe("com.tripleu.startergame");
    expect(tauriConf.build.frontendDist).toBe("../web");
    expect(tauriConf.bundle.active).toBe(true);
    expect(tauriConf.bundle.targets).toEqual(["msi", "nsis", "appimage", "deb", "dmg"]);
  });

  it("exports unpacked portable Steam-ready folder with SteamPipe VDF templates", async () => {
    const fs = new MemoryProjectFs();
    const { manifest, scenes } = makeFixture();

    const result = await exportDesktopBundle({
      fs,
      projectDir: "/proj",
      manifest,
      scenes,
      target: "steam-portable",
      steamAppId: 123450,
    });

    expect(result.outDir).toBe("/proj/dist/steam-portable");
    expect(result.rapierExcluded).toBe(true);

    const tauriConf = JSON.parse(
      await fs.readText("/proj/dist/steam-portable/src-tauri/tauri.conf.json"),
    );
    expect(tauriConf.bundle.active).toBe(false);
    expect(await fs.readText("/proj/dist/steam-portable/steam_appid.txt")).toBe("123450\n");
    expect(await fs.readText("/proj/dist/steam-portable/steampipe/app_build.vdf")).toContain(
      '"appid" "123450"',
    );
    expect(await fs.readText("/proj/dist/steam-portable/steampipe/depot_build.vdf")).toContain(
      '"DepotID" "123451"',
    );
  });

  it("rejects empty osTargets and invalid steamAppId", async () => {
    const fs = new MemoryProjectFs();
    const { manifest, scenes } = makeFixture();

    await expect(
      exportDesktopBundle({
        fs,
        projectDir: "/proj",
        manifest,
        scenes,
        target: "desktop-installer",
        osTargets: [],
      }),
    ).rejects.toThrow(RangeError);

    await expect(
      exportDesktopBundle({
        fs,
        projectDir: "/proj",
        manifest,
        scenes,
        target: "steam-portable",
        steamAppId: 0,
      }),
    ).rejects.toThrow(RangeError);
  });
});
