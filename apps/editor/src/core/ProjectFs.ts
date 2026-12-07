export interface ProjectFs {
  readText(path: string): Promise<string>;
  readBinary(path: string): Promise<Uint8Array>;
  writeTextAtomic(path: string, content: string): Promise<void>;
  writeBinary(path: string, content: Uint8Array): Promise<void>;
  copyFile(srcPath: string, destPath: string): Promise<void>;
  moveFile(srcPath: string, destPath: string): Promise<void>;
  removeFile(path: string): Promise<void>;
  mkdir(dirPath: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  listDir(dirPath: string): Promise<readonly string[]>;
}

export function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "") || "/";
}

export function joinPath(...parts: readonly string[]): string {
  const joined = parts
    .filter((p) => p.length > 0)
    .map((p, idx) => (idx === 0 ? p.replace(/\/+$/, "") : p.replace(/^\/+|\/+$/g, "")))
    .join("/");
  return normalizePath(joined);
}

export function dirName(path: string): string {
  const norm = normalizePath(path);
  const idx = norm.lastIndexOf("/");
  if (idx <= 0) return "/";
  return norm.slice(0, idx);
}

export class MemoryProjectFs implements ProjectFs {
  private readonly files = new Map<string, string | Uint8Array>();
  private readonly dirs = new Set<string>(["/"]);

  constructor(initialFiles?: Readonly<Record<string, string | Uint8Array>>) {
    if (initialFiles) {
      for (const [rawPath, content] of Object.entries(initialFiles)) {
        const norm = normalizePath(rawPath);
        this.ensureParentDirs(norm);
        this.files.set(
          norm,
          typeof content === "string" ? content : new Uint8Array(content),
        );
      }
    }
  }

  snapshot(): Readonly<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const key of [...this.files.keys()].sort()) {
      const val = this.files.get(key)!;
      out[key] = typeof val === "string" ? val : `[binary:${val.byteLength}B]`;
    }
    return out;
  }

  async readText(path: string): Promise<string> {
    const norm = normalizePath(path);
    const val = this.files.get(norm);
    if (val === undefined) {
      throw new Error(`File not found: "${norm}"`);
    }
    if (typeof val === "string") return val;
    return new TextDecoder().decode(val);
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const norm = normalizePath(path);
    const val = this.files.get(norm);
    if (val === undefined) {
      throw new Error(`File not found: "${norm}"`);
    }
    if (typeof val === "string") {
      return new TextEncoder().encode(val);
    }
    return new Uint8Array(val);
  }

  async writeTextAtomic(path: string, content: string): Promise<void> {
    const norm = normalizePath(path);
    this.ensureParentDirs(norm);
    this.files.set(norm, content);
  }

  async writeBinary(path: string, content: Uint8Array): Promise<void> {
    const norm = normalizePath(path);
    this.ensureParentDirs(norm);
    this.files.set(norm, new Uint8Array(content));
  }

  async copyFile(srcPath: string, destPath: string): Promise<void> {
    const src = normalizePath(srcPath);
    const dest = normalizePath(destPath);
    const val = this.files.get(src);
    if (val === undefined) {
      throw new Error(`Source file not found: "${src}"`);
    }
    this.ensureParentDirs(dest);
    this.files.set(dest, typeof val === "string" ? val : new Uint8Array(val));
  }

  async moveFile(srcPath: string, destPath: string): Promise<void> {
    const src = normalizePath(srcPath);
    const dest = normalizePath(destPath);
    if (src === dest) return;
    await this.copyFile(src, dest);
    this.files.delete(src);
  }

  async removeFile(path: string): Promise<void> {
    const norm = normalizePath(path);
    this.files.delete(norm);
    // Also remove nested files if removing a directory entry
    const prefix = `${norm}/`;
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(prefix)) {
        this.files.delete(key);
      }
    }
    for (const dir of [...this.dirs]) {
      if (dir === norm || dir.startsWith(prefix)) {
        this.dirs.delete(dir);
      }
    }
  }

  async mkdir(dirPath: string): Promise<void> {
    const norm = normalizePath(dirPath);
    this.ensureParentDirs(norm);
    this.dirs.add(norm);
  }

  async exists(path: string): Promise<boolean> {
    const norm = normalizePath(path);
    return this.files.has(norm) || this.dirs.has(norm);
  }

  async listDir(dirPath: string): Promise<readonly string[]> {
    const norm = normalizePath(dirPath);
    const prefix = norm === "/" ? "/" : `${norm}/`;
    const entries = new Set<string>();

    for (const key of this.files.keys()) {
      if (key.startsWith(prefix)) {
        const rest = key.slice(prefix.length);
        const firstSeg = rest.split("/")[0];
        if (firstSeg) entries.add(firstSeg);
      }
    }
    for (const dir of this.dirs) {
      if (dir !== norm && dir.startsWith(prefix)) {
        const rest = dir.slice(prefix.length);
        const firstSeg = rest.split("/")[0];
        if (firstSeg) entries.add(firstSeg);
      }
    }

    return [...entries].sort();
  }

  private ensureParentDirs(path: string): void {
    const parts = path.split("/");
    let cur = path.startsWith("/") ? "" : ".";
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i]!;
      if (!seg && i === 0) continue;
      cur = cur === "" ? `/${seg}` : `${cur}/${seg}`;
      this.dirs.add(normalizePath(cur));
    }
  }
}
