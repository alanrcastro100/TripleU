import { describe, expect, it } from "vitest";
import { Script, type Entity, type ScriptContext } from "@tripleu/runtime";
import { PlaySession, type PlayConsoleEntry } from "./PlaySession.js";
import { MemoryProjectFs } from "./ProjectFs.js";
import { ProjectPersistence } from "./ProjectPersistence.js";
import { checkScriptDeterminism } from "./ScriptCompiler.js";
import { ScriptManagerService } from "./ScriptManagerService.js";
import { createAddNodeCommand } from "./scene-commands.js";

class MoverScript extends Script<Entity> {
  override onReady(ctx: ScriptContext): void {
    ctx.log("ready", this.node.id);
  }
  override onTick(dt: number): void {
    this.node.transform.x += 60 * dt;
  }
}

class FaultyScript extends Script<Entity> {
  override onTick(): void {
    throw new Error("boom in user script");
  }
}

describe("ScriptCompiler, ScriptManagerService & PlaySession", () => {
  it("flags non-deterministic globals with accurate line/column numbers", () => {
    const badSource = `
      // Math.random() inside comment is ignored
      const a = Math.random();
      const b = Date.now();
      const c = window.innerWidth;
      setTimeout(() => {}, 10);
    `;
    const diags = checkScriptDeterminism("scripts/bad.ts", badSource);
    expect(diags.map((d) => d.code)).toEqual([
      "TRIPLEU_DET_RANDOM",
      "TRIPLEU_DET_DATE_NOW",
      "TRIPLEU_DET_WINDOW",
      "TRIPLEU_DET_TIMEOUT",
    ]);
    expect(diags[0]!.line).toBe(3);

    const clean = `export default class Clean { onTick(dt: number, ctx: any) { return ctx.rng() * dt; } }`;
    expect(checkScriptDeterminism("scripts/clean.ts", clean)).toEqual([]);
  });

  it("creates scripts, registers them in manifest/assets.gen.ts, and runs PlaySession from in-memory doc", async () => {
    const fs = new MemoryProjectFs();
    const persistence = new ProjectPersistence(fs);
    const doc = await persistence.createProject({
      projectDir: "/projects/play",
      name: "PlayTest",
      tickRate: 60,
      seed: 7,
    });

    const manager = new ScriptManagerService(fs, doc, {
      async compile() {
        return { ok: true, bundleCode: "export const scripts = {};", diagnostics: [], buildId: 1 };
      },
    });

    const { scriptId } = await manager.createScript({
      className: "HeroMover",
      relPath: "scripts/hero-mover.ts",
      uuid: "44444444-4444-4444-8444-000000000001",
    });

    const gen = await fs.readText("/projects/play/assets.gen.ts");
    expect(gen).toContain(scriptId);

    const buildRes = await manager.rebuildAll();
    expect(buildRes.ok).toBe(true);

    // Add entity with script to unsaved in-memory EditorDocument
    doc.execute(
      createAddNodeCommand(doc.state.activeSceneId, "root", {
        id: "hero",
        type: "Entity",
        transform: { x: 10, y: 0 },
        scripts: [{ scriptId }],
      }),
    );

    const logs: PlayConsoleEntry[] = [];
    const session = new PlaySession({
      manifest: doc.state.manifest,
      scenes: doc.state.scenes,
      entrySceneId: doc.state.activeSceneId,
      scripts: { [scriptId]: MoverScript },
      onConsole: (e) => logs.push(e),
    });

    session.pause();
    session.stepSingleTick();
    expect(logs.some((l) => l.message === "ready hero")).toBe(true);
    const heroNode = session.engine.currentScene.findById("hero") as Entity;
    expect(heroNode.transform.x).toBeCloseTo(11, 5);
    // EditorDocument remains untouched
    expect(doc.state.scenes[doc.state.activeSceneId]!.root.children?.[1]?.transform?.x).toBe(10);

    session.markScriptsStale();
    expect(session.scriptsStale).toBe(true);
    session.dispose();
    expect(session.running).toBe(false);
  });

  it("contains uncaught user script errors by pausing PlaySession and logging", async () => {
    const fs = new MemoryProjectFs();
    const persistence = new ProjectPersistence(fs);
    const doc = await persistence.createProject({
      projectDir: "/projects/err",
      name: "ErrTest",
      tickRate: 60,
      seed: 1,
    });

    const sid = "44444444-4444-4444-8444-000000000099";
    doc.execute(
      createAddNodeCommand(doc.state.activeSceneId, "root", {
        id: "buggy",
        type: "Entity",
        scripts: [{ scriptId: sid }],
      }),
    );

    const errors: string[] = [];
    const session = new PlaySession({
      manifest: doc.state.manifest,
      scenes: doc.state.scenes,
      entrySceneId: doc.state.activeSceneId,
      scripts: { [sid]: FaultyScript },
      onError: (e) => errors.push(e.message),
    });

    session.stepSingleTick();
    expect(session.paused).toBe(true);
    expect(errors).toEqual(["boom in user script"]);
    session.dispose();
  });
});
