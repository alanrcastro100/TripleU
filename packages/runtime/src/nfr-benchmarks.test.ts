import { describe, expect, it } from "vitest";
import { Engine } from "./Engine.js";
import {
  parseProjectManifest,
  parseSceneDocument,
  type SerializedNode,
} from "./serialization/serializers.js";

const TEX_ID = "3f0c4d2e-1111-4a2b-8c3d-000000000001";
const SCENE_ID = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";

interface NodeFsSubset {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding?: string): string | Uint8Array;
  statSync(path: string): { isDirectory(): boolean };
}

interface NodePathSubset {
  join(...paths: string[]): string;
  resolve(...paths: string[]): string;
}

interface NodeZlibSubset {
  gzipSync(data: Uint8Array, opts?: { level?: number }): Uint8Array;
}

interface NodeProcessSubset {
  cwd(): string;
  hrtime: { bigint(): bigint };
}

function getNodeProcess(): NodeProcessSubset {
  return (globalThis as unknown as { process: NodeProcessSubset }).process;
}

function nowMs(): number {
  return Number(getNodeProcess().hrtime.bigint()) / 1e6;
}

function collectJsFiles(fs: NodeFsSubset, path: NodePathSubset, dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) {
      collectJsFiles(fs, path, full, out);
    } else if (entry.endsWith(".js")) {
      out.push(full);
    }
  }
  return out;
}

describe("NFR Verification Suite (@tripleu/runtime)", () => {
  it("NFR Performance (Desktop): 1,000 active EntitySprite nodes @ 60 Hz stay well under 16.67ms/tick", () => {
    const children: SerializedNode[] = [];
    for (let i = 0; i < 1000; i++) {
      children.push({
        id: `sp_${i}`,
        type: "EntitySprite",
        assetId: TEX_ID,
        zIndex: i % 10,
        transform: { x: (i % 40) * 32, y: Math.floor(i / 40) * 32 },
      });
    }

    const manifest = parseProjectManifest({
      formatVersion: 1,
      name: "Bench1000",
      seed: 42,
      entrySceneId: SCENE_ID,
      settings: {
        tickRate: 60,
        maxCatchUpTicks: 5,
        viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
        physics: { adapter: "none" },
      },
      assets: { [TEX_ID]: { key: "textures.unit", type: "texture", path: "unit.png" } },
      scenes: { [SCENE_ID]: { key: "scenes.bench", path: "bench.u3scene.json" } },
      scripts: {},
    });

    const scene = parseSceneDocument({
      formatVersion: 1,
      id: SCENE_ID,
      name: "Bench1000",
      root: { id: "root", type: "Scene", children },
    });

    const engine = new Engine({ manifest, scenes: { [SCENE_ID]: scene } });
    engine.stepTicks(5);

    const t0 = nowMs();
    const snaps = engine.stepTicks(60);
    const avgTickMs = (nowMs() - t0) / 60;

    expect(snaps[59]!.items.length).toBe(1000);
    expect(avgTickMs).toBeLessThan(16.67);
    engine.dispose();
  });

  it("NFR Performance + Determinism: 500 active sprites with SimplePhysicsAdapter @ 60 Hz stay under budget and replay identically", () => {
    const children: SerializedNode[] = [];
    for (let i = 0; i < 500; i++) {
      children.push({
        id: `phys_${String(i).padStart(3, "0")}`,
        type: "EntitySprite",
        assetId: TEX_ID,
        transform: { x: (i % 25) * 48, y: Math.floor(i / 25) * 48 },
        collider: {
          shape: "box",
          width: 32,
          height: 32,
          isTrigger: false,
          isStatic: i % 5 === 0,
          layer: 1,
          mask: 1,
        },
      });
    }

    const manifest = parseProjectManifest({
      formatVersion: 1,
      name: "Bench500Phys",
      seed: 99,
      entrySceneId: SCENE_ID,
      settings: {
        tickRate: 60,
        maxCatchUpTicks: 5,
        viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
        physics: { adapter: "simple" },
      },
      assets: { [TEX_ID]: { key: "textures.unit", type: "texture", path: "unit.png" } },
      scenes: { [SCENE_ID]: { key: "scenes.bench", path: "bench.u3scene.json" } },
      scripts: {},
    });

    const scene = parseSceneDocument({
      formatVersion: 1,
      id: SCENE_ID,
      name: "Bench500Phys",
      root: { id: "root", type: "Scene", children },
    });

    const runOnce = () => {
      const eng = new Engine({ manifest, scenes: { [SCENE_ID]: scene } });
      const t0 = nowMs();
      const snaps = eng.stepTicks(30);
      const avgMs = (nowMs() - t0) / 30;
      eng.dispose();
      return { avgMs, lastJson: JSON.stringify(snaps[29]) };
    };

    const r1 = runOnce();
    const r2 = runOnce();
    expect(r1.avgMs).toBeLessThan(16.67);
    expect(r1.lastJson).toBe(r2.lastJson);
  });

  it("NFR Bundle Size & Zero Deps: @tripleu/runtime has 0 runtime dependencies and <= 50 KB gzipped", async () => {
    const fsMod = (await import(/* @vite-ignore */ `node:${"fs"}`)) as NodeFsSubset;
    const pathMod = (await import(/* @vite-ignore */ `node:${"path"}`)) as NodePathSubset;
    const zlibMod = (await import(/* @vite-ignore */ `node:${"zlib"}`)) as NodeZlibSubset;

    const pkgRoot = pathMod.resolve(getNodeProcess().cwd(), "packages/runtime");
    const pkgJson = JSON.parse(
      fsMod.readFileSync(pathMod.join(pkgRoot, "package.json"), "utf8") as string,
    ) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkgJson.dependencies ?? {})).toEqual([]);

    const distDir = pathMod.join(pkgRoot, "dist");
    const jsFiles = collectJsFiles(fsMod, pathMod, distDir);
    expect(jsFiles.length).toBeGreaterThan(0);

    const chunks = jsFiles.map((f) => fsMod.readFileSync(f) as Uint8Array);
    const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      combined.set(c, offset);
      offset += c.byteLength;
    }

    const gzippedBytes = zlibMod.gzipSync(combined, { level: 9 }).byteLength;
    expect(gzippedBytes).toBeLessThanOrEqual(50 * 1024);
  });
});
