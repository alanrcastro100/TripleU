import type {
  SpriteAnimClip,
  SpritesheetConfig,
  TweenConfig,
} from "../animation/types.js";
import type { ViewportConfig } from "../render/SnapshotBuilder.js";
import { Camera } from "../scene/Camera.js";
import { CoreSys } from "../scene/CoreSys.js";
import { CoreSysGrid } from "../scene/CoreSysGrid.js";
import { CoreSysGridSeq, type GridOrientation } from "../scene/CoreSysGridSeq.js";
import { Entity, type ColliderConfig } from "../scene/Entity.js";
import { EntitySprite, type NineSliceConfig } from "../scene/EntitySprite.js";
import { EntityText, type TextMode, type TextStyleConfig } from "../scene/EntityText.js";
import { EntityTilingSprite } from "../scene/EntityTilingSprite.js";
import { Node, type RenderSpace } from "../scene/Node.js";
import { Scene } from "../scene/Scene.js";
import {
  SoundBasic,
  SoundComplex,
  type SoundComplexStateConfig,
} from "../scene/Sound.js";
import type { Transform2DData } from "../scene/Transform2D.js";
import type { JsonValue } from "../scripting/Script.js";
import type { ScriptHost } from "../scripting/ScriptHost.js";
import { MissingAssetError, SchemaValidationError } from "./errors.js";
import { expandSceneInstance } from "./scene-instance.js";

export type AssetType = "texture" | "audio" | "font" | "bitmapFont";

export interface AssetEntry {
  readonly key: string;
  readonly type: AssetType;
  readonly path: string;
  readonly meta?: Record<string, unknown>;
}

export interface PathRegistryEntry {
  readonly key: string;
  readonly path: string;
}

export interface AudioBusConfig {
  readonly id: string;
  readonly name: string;
  readonly volume: number;
  readonly mute: boolean;
  readonly maxConcurrent: number | null;
  readonly onOverflow: "reject" | "stealOldest";
  readonly effects: readonly unknown[];
}

export interface ProjectManifest {
  readonly formatVersion: 1;
  readonly name: string;
  readonly seed: number;
  readonly entrySceneId: string;
  readonly settings: {
    readonly tickRate: number;
    readonly maxCatchUpTicks: number;
    readonly viewport: ViewportConfig;
    readonly physics: {
      readonly adapter: "none" | "simple" | "rapier";
    };
    readonly audio?: {
      readonly buses: readonly AudioBusConfig[];
    };
    readonly export?: {
      readonly targets: readonly string[];
    };
  };
  readonly assets: Readonly<Record<string, AssetEntry>>;
  readonly scenes: Readonly<Record<string, PathRegistryEntry>>;
  readonly scripts: Readonly<Record<string, PathRegistryEntry>>;
}

export type SerializedNodeType =
  | "Scene"
  | "Node"
  | "Entity"
  | "EntitySprite"
  | "EntityTilingSprite"
  | "EntityText"
  | "Camera"
  | "CoreSys"
  | "CoreSysGrid"
  | "CoreSysGridSeq"
  | "SoundBasic"
  | "SoundComplex"
  | "SceneInstance";

export interface SerializedScriptBinding {
  readonly scriptId: string;
  readonly props?: Record<string, JsonValue>;
}

export interface SerializedNode {
  readonly id: string;
  readonly type: SerializedNodeType;
  readonly name?: string;
  readonly enabled?: boolean;
  readonly transform?: Partial<Transform2DData>;
  readonly zIndex?: number;
  readonly visible?: boolean;
  readonly space?: RenderSpace;
  readonly assetId?: string;
  readonly tint?: number;
  readonly alpha?: number;
  readonly nineSlice?: NineSliceConfig;
  readonly spritesheet?: SpritesheetConfig;
  readonly clips?: readonly SpriteAnimClip[];
  readonly defaultClip?: string;
  readonly tweens?: readonly TweenConfig[];
  readonly width?: number;
  readonly height?: number;
  readonly tilePositionX?: number;
  readonly tilePositionY?: number;
  readonly tileScaleX?: number;
  readonly tileScaleY?: number;
  readonly tileRotation?: number;
  readonly text?: string;
  readonly mode?: TextMode;
  readonly fontAssetId?: string;
  readonly style?: TextStyleConfig;
  readonly zoom?: number;
  readonly active?: boolean;
  readonly collider?: ColliderConfig;
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly cellWidth?: number;
  readonly cellHeight?: number;
  readonly cols?: number;
  readonly rows?: number;
  readonly orientation?: GridOrientation;
  readonly busId?: string;
  readonly volume?: number;
  readonly loop?: boolean;
  readonly autoplay?: boolean;
  readonly initialState?: string;
  readonly states?: Readonly<Record<string, SoundComplexStateConfig>>;
  readonly scripts?: readonly SerializedScriptBinding[];
  readonly instanceOf?: string;
  readonly overrides?: Readonly<Record<string, Partial<SerializedNode>>>;
  readonly children?: readonly SerializedNode[];
  readonly editor?: Record<string, unknown>;
}

export interface SceneDocument {
  readonly formatVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly root: SerializedNode;
}

export interface SceneBuildContext {
  readonly manifest: ProjectManifest;
  readonly scriptHost: ScriptHost;
  readonly resolveScene?: (sceneId: string) => SceneDocument | undefined;
  readonly activeSceneStack?: readonly string[];
}

const VALID_ASSET_TYPES = new Set<string>(["texture", "audio", "font", "bitmapFont"]);
const VALID_SCALE_MODES = new Set<string>(["letterbox", "stretch", "integer"]);
const VALID_PHYSICS_ADAPTERS = new Set<string>(["none", "simple", "rapier"]);
const VALID_NODE_TYPES = new Set<string>([
  "Scene",
  "Node",
  "Entity",
  "EntitySprite",
  "EntityTilingSprite",
  "EntityText",
  "Camera",
  "CoreSys",
  "CoreSysGrid",
  "CoreSysGridSeq",
  "SoundBasic",
  "SoundComplex",
  "SceneInstance",
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function expectString(v: unknown, path: string): string {
  if (typeof v !== "string" || v.length === 0) {
    throw new SchemaValidationError(path, "expected non-empty string");
  }
  return v;
}

function expectFiniteNumber(v: unknown, path: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new SchemaValidationError(path, "expected finite number");
  }
  return v;
}

export function parseProjectManifest(raw: unknown): ProjectManifest {
  if (!isRecord(raw)) {
    throw new SchemaValidationError("$", "expected JSON object");
  }
  if (raw.formatVersion !== 1) {
    throw new SchemaValidationError("$.formatVersion", "expected formatVersion 1");
  }

  const name = expectString(raw.name, "$.name");
  const seed = expectFiniteNumber(raw.seed, "$.seed");
  const entrySceneId = expectString(raw.entrySceneId, "$.entrySceneId");

  if (!isRecord(raw.settings)) {
    throw new SchemaValidationError("$.settings", "expected object");
  }
  const tickRate = expectFiniteNumber(raw.settings.tickRate, "$.settings.tickRate");
  if (tickRate < 15 || tickRate > 240) {
    throw new SchemaValidationError("$.settings.tickRate", "must be in [15, 240]");
  }
  const maxCatchUpTicks =
    raw.settings.maxCatchUpTicks !== undefined
      ? expectFiniteNumber(raw.settings.maxCatchUpTicks, "$.settings.maxCatchUpTicks")
      : 5;
  if (!Number.isInteger(maxCatchUpTicks) || maxCatchUpTicks < 1 || maxCatchUpTicks > 60) {
    throw new SchemaValidationError(
      "$.settings.maxCatchUpTicks",
      "must be an integer in [1, 60]",
    );
  }

  const vp = raw.settings.viewport;
  if (!isRecord(vp)) {
    throw new SchemaValidationError("$.settings.viewport", "expected object");
  }
  const vpWidth = expectFiniteNumber(vp.width, "$.settings.viewport.width");
  const vpHeight = expectFiniteNumber(vp.height, "$.settings.viewport.height");
  if (vpWidth <= 0 || vpHeight <= 0) {
    throw new SchemaValidationError("$.settings.viewport", "width and height must be > 0");
  }
  const scaleMode = expectString(vp.scaleMode, "$.settings.viewport.scaleMode");
  if (!VALID_SCALE_MODES.has(scaleMode)) {
    throw new SchemaValidationError(
      "$.settings.viewport.scaleMode",
      `invalid scaleMode "${scaleMode}"`,
    );
  }
  if (typeof vp.pixelArt !== "boolean") {
    throw new SchemaValidationError("$.settings.viewport.pixelArt", "expected boolean");
  }

  const phys = raw.settings.physics;
  if (!isRecord(phys)) {
    throw new SchemaValidationError("$.settings.physics", "expected object");
  }
  const adapter = expectString(phys.adapter, "$.settings.physics.adapter");
  if (!VALID_PHYSICS_ADAPTERS.has(adapter)) {
    throw new SchemaValidationError(
      "$.settings.physics.adapter",
      `invalid adapter "${adapter}"`,
    );
  }

  let audioSettings: { readonly buses: readonly AudioBusConfig[] } | undefined;
  if (raw.settings.audio !== undefined) {
    if (!isRecord(raw.settings.audio)) {
      throw new SchemaValidationError("$.settings.audio", "expected object");
    }
    if (!Array.isArray(raw.settings.audio.buses)) {
      throw new SchemaValidationError("$.settings.audio.buses", "expected array");
    }
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const buses: AudioBusConfig[] = [];
    for (let i = 0; i < raw.settings.audio.buses.length; i++) {
      const b = raw.settings.audio.buses[i];
      const p = `$.settings.audio.buses[${i}]`;
      if (!isRecord(b)) {
        throw new SchemaValidationError(p, "expected object");
      }
      const id = expectString(b.id, `${p}.id`);
      const busName = expectString(b.name, `${p}.name`);
      if (seenIds.has(id)) {
        throw new SchemaValidationError(`${p}.id`, `duplicate bus id "${id}"`);
      }
      if (seenNames.has(busName)) {
        throw new SchemaValidationError(`${p}.name`, `duplicate bus name "${busName}"`);
      }
      seenIds.add(id);
      seenNames.add(busName);

      const volume = expectFiniteNumber(b.volume, `${p}.volume`);
      if (volume < 0 || volume > 1) {
        throw new SchemaValidationError(`${p}.volume`, "must be in [0, 1]");
      }
      if (typeof b.mute !== "boolean") {
        throw new SchemaValidationError(`${p}.mute`, "expected boolean");
      }
      let maxConcurrent: number | null;
      if (b.maxConcurrent === null) {
        maxConcurrent = null;
      } else {
        const mc = expectFiniteNumber(b.maxConcurrent, `${p}.maxConcurrent`);
        if (!Number.isInteger(mc) || mc < 1) {
          throw new SchemaValidationError(
            `${p}.maxConcurrent`,
            "must be null or a positive integer",
          );
        }
        maxConcurrent = mc;
      }
      const onOverflow = expectString(b.onOverflow, `${p}.onOverflow`);
      if (onOverflow !== "reject" && onOverflow !== "stealOldest") {
        throw new SchemaValidationError(
          `${p}.onOverflow`,
          `invalid onOverflow "${onOverflow}"`,
        );
      }
      const effects = Array.isArray(b.effects) ? b.effects : [];
      buses.push({
        id,
        name: busName,
        volume,
        mute: b.mute,
        maxConcurrent,
        onOverflow,
        effects,
      });
    }
    audioSettings = { buses };
  }

  if (!isRecord(raw.assets)) {
    throw new SchemaValidationError("$.assets", "expected object");
  }
  const assets: Record<string, AssetEntry> = {};
  for (const [id, entry] of Object.entries(raw.assets)) {
    const p = `$.assets["${id}"]`;
    if (!isRecord(entry)) {
      throw new SchemaValidationError(p, "expected object");
    }
    const type = expectString(entry.type, `${p}.type`);
    if (!VALID_ASSET_TYPES.has(type)) {
      throw new SchemaValidationError(`${p}.type`, `invalid asset type "${type}"`);
    }
    assets[id] = {
      key: expectString(entry.key, `${p}.key`),
      type: type as AssetType,
      path: expectString(entry.path, `${p}.path`),
      ...(isRecord(entry.meta) ? { meta: entry.meta } : {}),
    };
  }

  if (!isRecord(raw.scenes)) {
    throw new SchemaValidationError("$.scenes", "expected object");
  }
  const scenes: Record<string, PathRegistryEntry> = {};
  for (const [id, entry] of Object.entries(raw.scenes)) {
    const p = `$.scenes["${id}"]`;
    if (!isRecord(entry)) throw new SchemaValidationError(p, "expected object");
    scenes[id] = {
      key: expectString(entry.key, `${p}.key`),
      path: expectString(entry.path, `${p}.path`),
    };
  }

  if (!isRecord(raw.scripts)) {
    throw new SchemaValidationError("$.scripts", "expected object");
  }
  const scripts: Record<string, PathRegistryEntry> = {};
  for (const [id, entry] of Object.entries(raw.scripts)) {
    const p = `$.scripts["${id}"]`;
    if (!isRecord(entry)) throw new SchemaValidationError(p, "expected object");
    scripts[id] = {
      key: expectString(entry.key, `${p}.key`),
      path: expectString(entry.path, `${p}.path`),
    };
  }

  return {
    formatVersion: 1,
    name,
    seed,
    entrySceneId,
    settings: {
      tickRate,
      maxCatchUpTicks,
      viewport: {
        width: vpWidth,
        height: vpHeight,
        scaleMode: scaleMode as ViewportConfig["scaleMode"],
        pixelArt: vp.pixelArt,
      },
      physics: {
        adapter: adapter as "none" | "simple" | "rapier",
      },
      ...(audioSettings ? { audio: audioSettings } : {}),
    },
    assets,
    scenes,
    scripts,
  };
}

function validateSerializedNode(raw: unknown, path: string): SerializedNode {
  if (!isRecord(raw)) {
    throw new SchemaValidationError(path, "expected node object");
  }
  expectString(raw.id, `${path}.id`);
  const type = expectString(raw.type, `${path}.type`);
  if (!VALID_NODE_TYPES.has(type)) {
    throw new SchemaValidationError(`${path}.type`, `unknown node type "${type}"`);
  }
  if (type === "SceneInstance") {
    expectString(raw.instanceOf, `${path}.instanceOf`);
    if (raw.overrides !== undefined) {
      if (!isRecord(raw.overrides)) {
        throw new SchemaValidationError(`${path}.overrides`, "expected object");
      }
      for (const [overridePath, patch] of Object.entries(raw.overrides)) {
        if (
          overridePath !== "root" &&
          (!overridePath.startsWith("root/") ||
            overridePath.length <= "root/".length ||
            overridePath.split("/").some((seg) => seg.length === 0))
        ) {
          throw new SchemaValidationError(
            `${path}.overrides["${overridePath}"]`,
            'override path must be "root" or "root/<path>" with non-empty segments',
          );
        }
        if (!isRecord(patch)) {
          throw new SchemaValidationError(
            `${path}.overrides["${overridePath}"]`,
            "expected override patch object",
          );
        }
      }
    }
  }
  if (type === "SoundComplex" && raw.states !== undefined) {
    if (!isRecord(raw.states)) {
      throw new SchemaValidationError(`${path}.states`, "expected object");
    }
    for (const [stateName, cfg] of Object.entries(raw.states)) {
      const sp = `${path}.states["${stateName}"]`;
      if (!isRecord(cfg)) {
        throw new SchemaValidationError(sp, "expected state config object");
      }
      expectString(cfg.assetId, `${sp}.assetId`);
      if (cfg.volume !== undefined) {
        const vol = expectFiniteNumber(cfg.volume, `${sp}.volume`);
        if (vol < 0 || vol > 1) {
          throw new SchemaValidationError(`${sp}.volume`, "must be in [0, 1]");
        }
      }
      if (cfg.fadeMs !== undefined) {
        const fade = expectFiniteNumber(cfg.fadeMs, `${sp}.fadeMs`);
        if (fade < 0) {
          throw new SchemaValidationError(`${sp}.fadeMs`, "must be >= 0");
        }
      }
      if (cfg.transitionMode !== undefined) {
        if (cfg.transitionMode !== "immediate" && cfg.transitionMode !== "onClipEnd") {
          throw new SchemaValidationError(
            `${sp}.transitionMode`,
            `invalid transitionMode "${String(cfg.transitionMode)}"`,
          );
        }
      }
    }
  }
  if (raw.spritesheet !== undefined) {
    if (!isRecord(raw.spritesheet)) {
      throw new SchemaValidationError(`${path}.spritesheet`, "expected object");
    }
    const cw = expectFiniteNumber(raw.spritesheet.cellWidth, `${path}.spritesheet.cellWidth`);
    const ch = expectFiniteNumber(raw.spritesheet.cellHeight, `${path}.spritesheet.cellHeight`);
    if (cw <= 0 || ch <= 0) {
      throw new SchemaValidationError(`${path}.spritesheet`, "cellWidth and cellHeight must be > 0");
    }
  }
  if (raw.clips !== undefined) {
    if (!Array.isArray(raw.clips)) {
      throw new SchemaValidationError(`${path}.clips`, "expected array");
    }
    raw.clips.forEach((clip, idx) => {
      const cp = `${path}.clips[${idx}]`;
      if (!isRecord(clip)) throw new SchemaValidationError(cp, "expected object");
      expectString(clip.name, `${cp}.name`);
      if (!Array.isArray(clip.frames) || clip.frames.length === 0) {
        throw new SchemaValidationError(`${cp}.frames`, "expected non-empty array");
      }
      const fps = expectFiniteNumber(clip.fps, `${cp}.fps`);
      if (fps <= 0) throw new SchemaValidationError(`${cp}.fps`, "must be > 0");
      const mode = expectString(clip.mode, `${cp}.mode`);
      if (mode !== "loop" && mode !== "reset" && mode !== "stopAtLast" && mode !== "reverse") {
        throw new SchemaValidationError(`${cp}.mode`, `invalid playback mode "${mode}"`);
      }
    });
  }
  if (raw.tweens !== undefined) {
    if (!Array.isArray(raw.tweens)) {
      throw new SchemaValidationError(`${path}.tweens`, "expected array");
    }
    raw.tweens.forEach((tw, idx) => {
      const tp = `${path}.tweens[${idx}]`;
      if (!isRecord(tw)) throw new SchemaValidationError(tp, "expected object");
      expectString(tw.id, `${tp}.id`);
      expectString(tw.property, `${tp}.property`);
      expectFiniteNumber(tw.to, `${tp}.to`);
      if (tw.delaySec !== undefined) {
        const delay = expectFiniteNumber(tw.delaySec, `${tp}.delaySec`);
        if (delay < 0) {
          throw new SchemaValidationError(`${tp}.delaySec`, "must be >= 0");
        }
      }
      if (tw.durationTicks !== undefined) {
        const dticks = expectFiniteNumber(tw.durationTicks, `${tp}.durationTicks`);
        if (!Number.isInteger(dticks) || dticks < 1) {
          throw new SchemaValidationError(`${tp}.durationTicks`, "must be integer >= 1");
        }
      } else if (tw.durationSec !== undefined) {
        const dsec = expectFiniteNumber(tw.durationSec, `${tp}.durationSec`);
        if (dsec <= 0) {
          throw new SchemaValidationError(`${tp}.durationSec`, "must be > 0");
        }
      }
    });
  }
  if (raw.children !== undefined) {
    if (!Array.isArray(raw.children)) {
      throw new SchemaValidationError(`${path}.children`, "expected array");
    }
    raw.children.forEach((child, idx) =>
      validateSerializedNode(child, `${path}.children[${idx}]`),
    );
  }
  return raw as unknown as SerializedNode;
}

export function parseSceneDocument(raw: unknown): SceneDocument {
  if (!isRecord(raw)) {
    throw new SchemaValidationError("$", "expected JSON object");
  }
  if (raw.formatVersion !== 1) {
    throw new SchemaValidationError("$.formatVersion", "expected formatVersion 1");
  }
  const id = expectString(raw.id, "$.id");
  const name = expectString(raw.name, "$.name");
  const root = validateSerializedNode(raw.root, "$.root");
  if (root.type !== "Scene") {
    throw new SchemaValidationError("$.root.type", 'root node must have type "Scene"');
  }

  return { formatVersion: 1, id, name, root };
}

function assertAssetExists(
  manifest: ProjectManifest,
  assetId: string,
  expectedTypes: readonly AssetType[],
  nodeId: string,
): void {
  const entry = manifest.assets[assetId];
  if (!entry) {
    throw new MissingAssetError(assetId, `referenced by node "${nodeId}"`);
  }
  if (!expectedTypes.includes(entry.type)) {
    throw new MissingAssetError(
      assetId,
      `asset type "${entry.type}" invalid for node "${nodeId}" (expected ${expectedTypes.join(" | ")})`,
    );
  }
}

function hydrateEntityFields(entity: Entity, data: SerializedNode): void {
  if (data.transform) entity.transform.set(data.transform);
  if (data.zIndex !== undefined) entity.zIndex = data.zIndex;
  if (data.visible !== undefined) entity.visible = data.visible;
  if (data.space !== undefined) entity.space = data.space;
  if (data.collider !== undefined) entity.collider = { ...data.collider };
  if (data.tweens) {
    for (const tw of data.tweens) {
      entity.addTween(tw);
    }
  }
}

function instantiateNode(data: SerializedNode, ctx: SceneBuildContext): Node {
  let node: Node;

  switch (data.type) {
    case "Scene":
      node = new Scene(data.id, data.name);
      break;
    case "Node":
      node = new Node(data.id, data.name);
      break;
    case "Entity": {
      const e = new Entity(data.id, data.name);
      hydrateEntityFields(e, data);
      node = e;
      break;
    }
    case "EntitySprite": {
      const assetId = data.assetId ?? "";
      assertAssetExists(ctx.manifest, assetId, ["texture"], data.id);
      const s = new EntitySprite(data.id, data.name, assetId);
      hydrateEntityFields(s, data);
      if (data.tint !== undefined) s.tint = data.tint;
      if (data.alpha !== undefined) s.alpha = data.alpha;
      if (data.nineSlice !== undefined) s.nineSlice = { ...data.nineSlice };
      if (data.spritesheet !== undefined) s.spritesheet = { ...data.spritesheet };
      if (data.clips) {
        for (const clip of data.clips) {
          s.defineClip(clip);
        }
      }
      if (data.defaultClip !== undefined) {
        s.defaultClip = data.defaultClip;
        if (s.clips.has(data.defaultClip)) {
          s.playAnim(data.defaultClip);
        }
      }
      node = s;
      break;
    }
    case "EntityTilingSprite": {
      const assetId = data.assetId ?? "";
      assertAssetExists(ctx.manifest, assetId, ["texture"], data.id);
      const ts = new EntityTilingSprite(
        data.id,
        data.name,
        assetId,
        data.width ?? 64,
        data.height ?? 64,
      );
      hydrateEntityFields(ts, data);
      if (data.tilePositionX !== undefined) ts.tilePositionX = data.tilePositionX;
      if (data.tilePositionY !== undefined) ts.tilePositionY = data.tilePositionY;
      if (data.tileScaleX !== undefined) ts.tileScaleX = data.tileScaleX;
      if (data.tileScaleY !== undefined) ts.tileScaleY = data.tileScaleY;
      if (data.tileRotation !== undefined) ts.tileRotation = data.tileRotation;
      if (data.tint !== undefined) ts.tint = data.tint;
      if (data.alpha !== undefined) ts.alpha = data.alpha;
      node = ts;
      break;
    }
    case "EntityText": {
      const mode: TextMode = data.mode ?? "standard";
      const fontAssetId = data.fontAssetId ?? null;
      if (mode === "bitmap") {
        assertAssetExists(ctx.manifest, fontAssetId ?? "", ["bitmapFont"], data.id);
      } else if (fontAssetId !== null) {
        assertAssetExists(ctx.manifest, fontAssetId, ["font"], data.id);
      }
      const txt = new EntityText(
        data.id,
        data.name,
        data.text ?? "",
        mode,
        data.style ?? { fontSize: 16, fill: 0xffffff },
        fontAssetId,
      );
      hydrateEntityFields(txt, data);
      if (data.tint !== undefined) txt.tint = data.tint;
      if (data.alpha !== undefined) txt.alpha = data.alpha;
      node = txt;
      break;
    }
    case "Camera": {
      const cam = new Camera(data.id, data.name, data.zoom ?? 1);
      hydrateEntityFields(cam, data);
      if (data.active !== undefined) cam.active = data.active;
      node = cam;
      break;
    }
    case "CoreSys": {
      node = new CoreSys(data.id, data.name);
      break;
    }
    case "CoreSysGrid": {
      node = new CoreSysGrid(data.id, data.name, {
        offsetX: data.offsetX ?? 0,
        offsetY: data.offsetY ?? 0,
        cellWidth: data.cellWidth ?? 32,
        cellHeight: data.cellHeight ?? 32,
        cols: data.cols ?? 1,
        rows: data.rows ?? 1,
      });
      break;
    }
    case "CoreSysGridSeq": {
      node = new CoreSysGridSeq(data.id, data.name, {
        offsetX: data.offsetX ?? 0,
        offsetY: data.offsetY ?? 0,
        cellWidth: data.cellWidth ?? 32,
        cellHeight: data.cellHeight ?? 32,
        cols: data.cols ?? 1,
        rows: data.rows ?? 1,
        ...(data.orientation !== undefined ? { orientation: data.orientation } : {}),
      });
      break;
    }
    case "SoundBasic": {
      const assetId = data.assetId ?? "";
      assertAssetExists(ctx.manifest, assetId, ["audio"], data.id);
      node = new SoundBasic(data.id, data.name, assetId, {
        ...(data.busId !== undefined ? { busId: data.busId } : {}),
        ...(data.volume !== undefined ? { volume: data.volume } : {}),
        ...(data.loop !== undefined ? { loop: data.loop } : {}),
        ...(data.autoplay !== undefined ? { autoplay: data.autoplay } : {}),
      });
      break;
    }
    case "SoundComplex": {
      const states = data.states ?? {};
      for (const cfg of Object.values(states)) {
        assertAssetExists(ctx.manifest, cfg.assetId, ["audio"], data.id);
      }
      node = new SoundComplex(data.id, data.name, {
        ...(data.busId !== undefined ? { busId: data.busId } : {}),
        ...(data.volume !== undefined ? { volume: data.volume } : {}),
        ...(data.autoplay !== undefined ? { autoplay: data.autoplay } : {}),
        ...(data.initialState !== undefined ? { initialState: data.initialState } : {}),
        states,
      });
      break;
    }
    case "SceneInstance": {
      if (!ctx.resolveScene) {
        throw new MissingAssetError(
          data.instanceOf ?? "",
          `SceneInstance "${data.id}" requires resolveScene in SceneBuildContext`,
        );
      }
      const expanded = expandSceneInstance(data, {
        resolveScene: ctx.resolveScene,
        ...(ctx.activeSceneStack ? { activeSceneStack: ctx.activeSceneStack } : {}),
        strictOverrides: true,
        strictMissingScene: true,
      });
      return instantiateNode(expanded.root, ctx);
    }
    default:
      // Forward-compatible placeholder for v0.6 SoundComplex
      node = new Node(data.id, data.name);
      break;
  }

  if (data.enabled !== undefined) {
    node.enabled = data.enabled;
  }

  if (data.scripts) {
    for (const binding of data.scripts) {
      ctx.scriptHost.attachScript(node, binding.scriptId, binding.props);
    }
  }

  if (data.children) {
    for (const childData of data.children) {
      node.addChild(instantiateNode(childData, ctx));
    }
  }

  return node;
}

export function buildSceneFromDocument(
  doc: SceneDocument,
  ctx: SceneBuildContext,
): Scene {
  const nextCtx: SceneBuildContext = {
    ...ctx,
    activeSceneStack: ctx.activeSceneStack ?? [doc.id],
  };
  const root = instantiateNode(doc.root, nextCtx);
  if (!(root instanceof Scene)) {
    throw new SchemaValidationError("$.root", "failed to instantiate Scene root");
  }
  return root;
}

export function buildSceneInstanceRoot(
  sourceDoc: SceneDocument,
  instanceId: string,
  ctx: SceneBuildContext,
  options?: {
    readonly name?: string;
    readonly overrides?: Readonly<Record<string, Partial<SerializedNode>>>;
  },
): Entity {
  const synthetic: SerializedNode = {
    id: instanceId,
    type: "SceneInstance",
    ...(options?.name !== undefined ? { name: options.name } : {}),
    instanceOf: sourceDoc.id,
    ...(options?.overrides !== undefined ? { overrides: options.overrides } : {}),
  };

  const resolveScene = (sceneId: string): SceneDocument | undefined =>
    sceneId === sourceDoc.id ? sourceDoc : ctx.resolveScene?.(sceneId);

  const expanded = expandSceneInstance(synthetic, {
    resolveScene,
    ...(ctx.activeSceneStack ? { activeSceneStack: ctx.activeSceneStack } : {}),
    strictOverrides: true,
    strictMissingScene: true,
  });

  const node = instantiateNode(expanded.root, { ...ctx, resolveScene });
  if (!(node instanceof Entity)) {
    throw new SchemaValidationError("$.root", "failed to instantiate SceneInstance Entity root");
  }
  return node;
}
