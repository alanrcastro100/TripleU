import { describe, expect, it } from "vitest";
import { AssetManagerService } from "./AssetManagerService.js";
import { MemoryProjectFs } from "./ProjectFs.js";
import { ProjectPersistence } from "./ProjectPersistence.js";
import { createAddNodeCommand } from "./scene-commands.js";

describe("AssetManagerService & assets.gen.ts", () => {
  it("imports, renames/moves without modifying scenes, updates assets.gen.ts, and ref-checks delete", async () => {
    const fs = new MemoryProjectFs({
      "/downloads/hero.png": new Uint8Array([137, 80, 78, 71]),
    });
    const persistence = new ProjectPersistence(fs);
    const doc = await persistence.createProject({
      projectDir: "/projects/game",
      name: "Game",
      seed: 10,
    });

    const assets = new AssetManagerService(fs, doc);
    const { assetId } = await assets.importAsset({
      sourcePath: "/downloads/hero.png",
      targetRelPath: "assets/hero.png",
      type: "texture",
      uuid: "11111111-1111-4111-8111-000000000001",
    });

    expect(await fs.exists("/projects/game/assets/hero.png")).toBe(true);
    let gen = await fs.readText("/projects/game/assets.gen.ts");
    expect(gen).toContain('hero: "11111111-1111-4111-8111-000000000001"');

    // Place sprite referencing assetId in scene and save
    doc.execute(
      createAddNodeCommand(doc.state.activeSceneId, "root", {
        id: "player",
        type: "EntitySprite",
        name: "Player",
        assetId,
        transform: { x: 100, y: 100 },
      }),
    );
    await persistence.saveProject(doc);
    const sceneBeforeMove = doc.state.scenes[doc.state.activeSceneId];

    // v0.3 Exit Criterion 2: Rename/move preserves all scene references and updates assets.gen.ts
    await assets.renameOrMoveAsset({
      assetId,
      newRelPath: "assets/characters/player.png",
      newKey: "textures.player",
    });

    expect(await fs.exists("/projects/game/assets/hero.png")).toBe(false);
    expect(await fs.exists("/projects/game/assets/characters/player.png")).toBe(true);
    expect(doc.state.scenes[doc.state.activeSceneId]).toBe(sceneBeforeMove);
    expect(doc.state.dirtySceneIds).toEqual([]);

    gen = await fs.readText("/projects/game/assets.gen.ts");
    expect(gen).toContain('player: "11111111-1111-4111-8111-000000000001"');
    expect(gen).not.toContain("hero:");

    // Reference-checked delete blocks without force
    const blocked = await assets.deleteAsset(assetId, { force: false });
    expect(blocked.deleted).toBe(false);
    expect(blocked.references).toHaveLength(1);
    expect(blocked.references[0]!.nodeId).toBe("player");

    // Force delete removes manifest entry while keeping scene node intact
    const forced = await assets.deleteAsset(assetId, { force: true, removeFile: true });
    expect(forced.deleted).toBe(true);
    expect(doc.state.manifest.assets[assetId]).toBeUndefined();
    expect(doc.state.scenes[doc.state.activeSceneId]).toBe(sceneBeforeMove);
  });
});
