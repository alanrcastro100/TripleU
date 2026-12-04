import { describe, expect, it } from "vitest";
import { parseProjectManifest, parseSceneDocument } from "@tripleu/runtime";
import { parseEditorSettings } from "./EditorSettings.js";
import { MemoryProjectFs } from "./ProjectFs.js";
import { ProjectPersistence } from "./ProjectPersistence.js";
import { createUpdateManifestCommand } from "./scene-commands.js";

describe("EditorDocument, ProjectPersistence & EditorSettings", () => {
  it("creates, opens, edits with undo/redo, and saves a project atomically", async () => {
    const fs = new MemoryProjectFs();
    const persistence = new ProjectPersistence(fs);

    const doc = await persistence.createProject({
      projectDir: "/projects/demo",
      name: "Demo Game",
      tickRate: 60,
      seed: 42,
    });

    expect(await fs.exists("/projects/demo/project.u3proj")).toBe(true);
    expect(await fs.exists("/projects/demo/scenes/main.u3scene.json")).toBe(true);
    expect(await fs.exists("/projects/demo/assets.gen.ts")).toBe(true);
    expect(await fs.exists("/projects/demo/tsconfig.json")).toBe(true);

    // Validate written files directly with @tripleu/runtime parsers
    const manifest = parseProjectManifest(
      JSON.parse(await fs.readText("/projects/demo/project.u3proj")),
    );
    const scene = parseSceneDocument(
      JSON.parse(await fs.readText("/projects/demo/scenes/main.u3scene.json")),
    );
    expect(manifest.name).toBe("Demo Game");
    expect(scene.id).toBe(manifest.entrySceneId);

    // Undo / redo on manifest edit
    doc.execute(createUpdateManifestCommand({ ...doc.state.manifest, name: "Renamed" }));
    expect(doc.state.manifest.name).toBe("Renamed");
    expect(doc.isDirty).toBe(true);
    expect(doc.undo()).toBe(true);
    expect(doc.state.manifest.name).toBe("Demo Game");
    expect(doc.redo()).toBe(true);
    expect(doc.state.manifest.name).toBe("Renamed");

    // Save clears dirty flags and persists to FS
    await persistence.saveProject(doc);
    expect(doc.isDirty).toBe(false);

    const reopened = await persistence.openProject("/projects/demo/project.u3proj");
    expect(reopened.state.manifest.name).toBe("Renamed");
  });

  it("writes timestamped autosave backups and prunes oldest copies beyond retentionCount", async () => {
    const fs = new MemoryProjectFs();
    const persistence = new ProjectPersistence(fs);
    const doc = await persistence.createProject({
      projectDir: "/projects/demo",
      name: "Demo",
      seed: 1,
    });

    await persistence.writeAutosaveBackup(doc, 2, "2026-12-04_10-00-01");
    await persistence.writeAutosaveBackup(doc, 2, "2026-12-04_10-00-02");
    await persistence.writeAutosaveBackup(doc, 2, "2026-12-04_10-00-03");

    const backups = await fs.listDir("/projects/demo/.tripleu-backups");
    expect(backups).toEqual(["2026-12-04_10-00-02", "2026-12-04_10-00-03"]);
  });

  it("parses EditorSettings with defaults and clamps out-of-range bounds", () => {
    const def = parseEditorSettings(null);
    expect(def.theme).toBe("night");
    expect(def.autosaveIntervalSec).toBe(120);
    expect(def.backupRetentionCount).toBe(10);

    const clamped = parseEditorSettings({
      theme: "light",
      locale: "es",
      autosaveIntervalSec: 5,
      backupRetentionCount: 999,
      externalEditorCommand: "cursor",
      autoRestartOnScriptChange: true,
    });
    expect(clamped.theme).toBe("light");
    expect(clamped.locale).toBe("es");
    expect(clamped.autosaveIntervalSec).toBe(30);
    expect(clamped.backupRetentionCount).toBe(50);
    expect(clamped.externalEditorCommand).toBe("cursor");
    expect(clamped.autoRestartOnScriptChange).toBe(true);
  });
});
