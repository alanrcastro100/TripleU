import { describe, expect, it } from "vitest";
import enBundle from "./editor-translations/en.json";
import esBundle from "./editor-translations/es.json";

interface NodeFsSubset {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: string): string;
  statSync(path: string): { isDirectory(): boolean };
}

interface NodePathSubset {
  join(...paths: string[]): string;
  resolve(...paths: string[]): string;
}

function collectTsxFiles(
  fs: NodeFsSubset,
  path: NodePathSubset,
  dir: string,
  out: string[] = [],
): string[] {
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) {
      collectTsxFiles(fs, path, full, out);
    } else if (entry.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("Localization Audit (apps/editor)", () => {
  it("defines every literal i18n.t() key used in React components inside en.json", async () => {
    const fsMod = (await import(/* @vite-ignore */ `node:${"fs"}`)) as NodeFsSubset;
    const pathMod = (await import(/* @vite-ignore */ `node:${"path"}`)) as NodePathSubset;
    const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();

    const editorSrc = pathMod.resolve(cwd, "apps/editor/src");
    const tsxFiles = collectTsxFiles(fsMod, pathMod, editorSrc);
    const enKeys = new Set(Object.keys(enBundle));
    const missing: string[] = [];

    const literalCallRe = /i18n\.t\(\s*"([^"]+)"/g;
    for (const file of tsxFiles) {
      const content = fsMod.readFileSync(file, "utf8");
      let match: RegExpExecArray | null;
      while ((match = literalCallRe.exec(content)) !== null) {
        const key = match[1]!;
        if (!enKeys.has(key)) {
          missing.push(`${file}: ${key}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it("ensures es.json contains only valid en.json keys with non-empty translations", () => {
    const enKeys = new Set(Object.keys(enBundle));
    for (const [key, value] of Object.entries(esBundle)) {
      expect(enKeys.has(key), `Orphan key in es.json: "${key}"`).toBe(true);
      expect(typeof value).toBe("string");
      expect(value.trim().length, `Empty translation in es.json: "${key}"`).toBeGreaterThan(0);
    }
  });
});
