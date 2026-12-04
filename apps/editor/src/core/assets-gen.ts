import type { ProjectManifest } from "@tripleu/runtime";

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function assertValidAssetKey(key: string): void {
  const segments = key.split(".");
  if (segments.length === 0) {
    throw new Error("Asset key cannot be empty");
  }
  for (const seg of segments) {
    if (!IDENTIFIER_RE.test(seg)) {
      throw new Error(
        `Asset key segment "${seg}" in "${key}" must be a valid TypeScript identifier`,
      );
    }
  }
}

export function deriveUniqueAssetKey(
  category: "textures" | "audio" | "fonts" | "scenes" | "scripts",
  fileName: string,
  existingKeys: ReadonlySet<string>,
): string {
  const baseName = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  const camel = baseName
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part, idx) =>
      idx === 0
        ? part.charAt(0).toLowerCase() + part.slice(1)
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join("");

  let safeName = camel || "asset";
  if (/^[0-9]/.test(safeName)) {
    safeName = `_${safeName}`;
  }

  const baseKey = `${category}.${safeName}`;
  if (!existingKeys.has(baseKey)) {
    return baseKey;
  }

  let n = 2;
  while (existingKeys.has(`${baseKey}${n}`)) {
    n++;
  }
  return `${baseKey}${n}`;
}

interface KeyTreeNode {
  value?: string;
  children: Map<string, KeyTreeNode>;
}

function insertKey(root: KeyTreeNode, key: string, uuid: string): void {
  assertValidAssetKey(key);
  const parts = key.split(".");
  let cur = root;
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i]!;
    if (cur.value !== undefined) {
      throw new Error(`Asset key conflict: "${key}" conflicts with existing prefix key`);
    }
    let next = cur.children.get(seg);
    if (!next) {
      next = { children: new Map() };
      cur.children.set(seg, next);
    }
    cur = next;
  }
  if (cur.value !== undefined || cur.children.size > 0) {
    throw new Error(`Asset key conflict: "${key}" duplicates or prefixes another key`);
  }
  cur.value = uuid;
}

function renderTree(node: KeyTreeNode, indent: number): string {
  const pad = " ".repeat(indent);
  const keys = [...node.children.keys()].sort();
  const lines: string[] = [];

  for (const k of keys) {
    const child = node.children.get(k)!;
    if (child.value !== undefined) {
      lines.push(`${pad}${k}: ${JSON.stringify(child.value)},`);
    } else {
      lines.push(`${pad}${k}: {`);
      lines.push(renderTree(child, indent + 2));
      lines.push(`${pad}},`);
    }
  }
  return lines.join("\n");
}

export function generateAssetsGenTs(manifest: ProjectManifest): string {
  const root: KeyTreeNode = { children: new Map() };

  for (const [uuid, entry] of Object.entries(manifest.assets)) {
    insertKey(root, entry.key, uuid);
  }
  for (const [uuid, entry] of Object.entries(manifest.scenes)) {
    insertKey(root, entry.key, uuid);
  }
  for (const [uuid, entry] of Object.entries(manifest.scripts)) {
    insertKey(root, entry.key, uuid);
  }

  const body = renderTree(root, 2);
  const inner = body.length > 0 ? `\n${body}\n` : "";
  return `// AUTO-GENERATED — DO NOT EDIT. Regenerated from project.u3proj.\nexport const Assets = {${inner}} as const;\n`;
}
