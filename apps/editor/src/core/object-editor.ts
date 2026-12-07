import {
  computeFrameRect,
  type FrameRect,
  type NineSliceConfig,
  type SceneDocument,
  type SerializedNode,
  type SoundComplexStateConfig,
  type SpriteAnimClip,
  type SpritesheetConfig,
  type TweenConfig,
} from "@tripleu/runtime";
import {
  addDirtySceneId,
  type EditorCommand,
  type EditorDocumentState,
} from "./EditorDocument.js";
import { findSerializedNode } from "./scene-commands.js";

const EPSILON = 1e-9;
const MAX_RANGE_EXPANSION = 1000;

/**
 * Parses a clip frame list supporting both comma-separated indices ("0,1,2,3")
 * and inclusive ranges ("0-3" or reverse "3-0", or mixed "0-2,5,7-9").
 */
export function parseFramesSpec(input: string): number[] {
  const result: number[] = [];
  for (const rawPart of input.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1]!, 10);
      const end = Number.parseInt(rangeMatch[2]!, 10);
      const step = start <= end ? 1 : -1;
      const count = Math.min(Math.abs(end - start) + 1, MAX_RANGE_EXPANSION);
      for (let i = 0; i < count; i++) {
        result.push(start + i * step);
      }
      continue;
    }
    if (/^\d+$/.test(part)) {
      result.push(Number.parseInt(part, 10));
    }
  }
  return result;
}

export interface PreviewPlaybackState {
  readonly frameIndex: number;
  readonly accumulatorSec: number;
  readonly playing: boolean;
  readonly frameRect: FrameRect;
}

export function createPreviewState(
  sheet: SpritesheetConfig,
  clip: SpriteAnimClip,
): PreviewPlaybackState {
  if (clip.frames.length === 0) {
    throw new RangeError(`Animation clip "${clip.name}" must define at least 1 frame`);
  }
  const startIndex = clip.mode === "reverse" ? clip.frames.length - 1 : 0;
  const frame = clip.frames[startIndex]!;
  return {
    frameIndex: startIndex,
    accumulatorSec: 0,
    playing: true,
    frameRect: computeFrameRect(sheet, frame, clip.row),
  };
}

export function stepPreviewState(
  state: PreviewPlaybackState,
  sheet: SpritesheetConfig,
  clip: SpriteAnimClip,
  dtSec: number,
): PreviewPlaybackState {
  if (!state.playing || clip.frames.length === 0 || clip.fps <= 0) {
    return state;
  }

  const frameDuration = 1 / clip.fps;
  let acc = state.accumulatorSec + Math.max(0, dtSec);
  let frameIndex = state.frameIndex;
  let playing: boolean = state.playing;
  const len = clip.frames.length;

  while (acc + EPSILON >= frameDuration && playing) {
    acc = Math.max(0, acc - frameDuration);
    if (clip.mode === "loop") {
      frameIndex = (frameIndex + 1) % len;
    } else if (clip.mode === "stopAtLast") {
      if (frameIndex + 1 < len) {
        frameIndex += 1;
      } else {
        playing = false;
        break;
      }
    } else if (clip.mode === "reset") {
      if (frameIndex + 1 < len) {
        frameIndex += 1;
      } else {
        frameIndex = 0;
        playing = false;
        break;
      }
    } else if (clip.mode === "reverse") {
      if (frameIndex - 1 >= 0) {
        frameIndex -= 1;
      } else {
        playing = false;
        break;
      }
    }
  }

  const frame = clip.frames[Math.max(0, Math.min(frameIndex, len - 1))]!;
  return {
    frameIndex,
    accumulatorSec: acc,
    playing,
    frameRect: computeFrameRect(sheet, frame, clip.row),
  };
}

export function computeSpritesheetCells(
  sheet: SpritesheetConfig,
  textureWidth: number,
  textureHeight: number,
): readonly { readonly col: number; readonly row: number; readonly rect: FrameRect }[] {
  if (!Number.isFinite(sheet.cellWidth) || sheet.cellWidth <= 0) {
    throw new RangeError(`cellWidth must be > 0, received ${String(sheet.cellWidth)}`);
  }
  if (!Number.isFinite(sheet.cellHeight) || sheet.cellHeight <= 0) {
    throw new RangeError(`cellHeight must be > 0, received ${String(sheet.cellHeight)}`);
  }
  const margin = sheet.margin ?? 0;
  const spacing = sheet.spacing ?? 0;
  const cells: Array<{ col: number; row: number; rect: FrameRect }> = [];

  for (let row = 0; ; row++) {
    const y = margin + row * (sheet.cellHeight + spacing);
    if (y + sheet.cellHeight > textureHeight + EPSILON) break;
    for (let col = 0; ; col++) {
      const x = margin + col * (sheet.cellWidth + spacing);
      if (x + sheet.cellWidth > textureWidth + EPSILON) break;
      cells.push({
        col,
        row,
        rect: computeFrameRect(sheet, col, row),
      });
    }
  }
  return cells;
}

const ENTITY_TYPES = new Set<string>([
  "Entity",
  "EntitySprite",
  "EntityTilingSprite",
  "EntityText",
  "Camera",
]);

function mapTree(
  node: SerializedNode,
  visitor: (n: SerializedNode) => SerializedNode,
): SerializedNode {
  const mappedChildren = node.children?.map((c) => mapTree(c, visitor));
  const next: SerializedNode = mappedChildren
    ? { ...node, children: mappedChildren }
    : node;
  return visitor(next);
}

function getSceneOrThrow(state: EditorDocumentState, sceneId: string): SceneDocument {
  const scene = state.scenes[sceneId];
  if (!scene) throw new Error(`Scene "${sceneId}" not found in EditorDocument`);
  return scene;
}

function replaceScene(
  state: EditorDocumentState,
  sceneId: string,
  nextScene: SceneDocument,
): EditorDocumentState {
  return {
    ...state,
    scenes: { ...state.scenes, [sceneId]: nextScene },
    dirtySceneIds: addDirtySceneId(state.dirtySceneIds, sceneId),
  };
}

function assertNodeType(
  scene: SceneDocument,
  nodeId: string,
  allowedTypes: ReadonlySet<string>,
): SerializedNode {
  const node = findSerializedNode(scene.root, nodeId);
  if (!node) throw new Error(`Node "${nodeId}" not found in scene "${scene.id}"`);
  if (!allowedTypes.has(node.type)) {
    throw new Error(
      `Node "${nodeId}" has incompatible type "${node.type}"`,
    );
  }
  return node;
}

const SPRITE_ONLY = new Set<string>(["EntitySprite"]);

export function createSetSpritesheetCommand(
  sceneId: string,
  nodeId: string,
  spritesheet: SpritesheetConfig | null,
): EditorCommand {
  if (spritesheet !== null) {
    if (!Number.isFinite(spritesheet.cellWidth) || spritesheet.cellWidth <= 0) {
      throw new RangeError(`cellWidth must be > 0, received ${String(spritesheet.cellWidth)}`);
    }
    if (!Number.isFinite(spritesheet.cellHeight) || spritesheet.cellHeight <= 0) {
      throw new RangeError(`cellHeight must be > 0, received ${String(spritesheet.cellHeight)}`);
    }
  }
  let prevScene: SceneDocument | null = null;
  return {
    label: spritesheet ? `Set spritesheet on "${nodeId}"` : `Clear spritesheet on "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, SPRITE_ONLY);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        if (spritesheet === null) {
          const { spritesheet: _removed, ...rest } = n;
          return rest;
        }
        return { ...n, spritesheet: { ...spritesheet } };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

export function createUpsertAnimClipCommand(
  sceneId: string,
  nodeId: string,
  clip: SpriteAnimClip,
): EditorCommand {
  if (!clip.name || clip.name.length === 0) {
    throw new RangeError("Animation clip name must be non-empty");
  }
  if (!Array.isArray(clip.frames) || clip.frames.length === 0) {
    throw new RangeError(`Animation clip "${clip.name}" must define at least 1 frame`);
  }
  if (!Number.isFinite(clip.fps) || clip.fps <= 0) {
    throw new RangeError(`Animation clip "${clip.name}" fps must be > 0`);
  }
  let prevScene: SceneDocument | null = null;
  return {
    label: `Save clip "${clip.name}" on "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, SPRITE_ONLY);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        const existing = [...(n.clips ?? [])];
        const idx = existing.findIndex((c) => c.name === clip.name);
        const copy: SpriteAnimClip = { ...clip, frames: [...clip.frames] };
        if (idx >= 0) {
          existing[idx] = copy;
        } else {
          existing.push(copy);
        }
        return { ...n, clips: existing };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

export function createDeleteAnimClipCommand(
  sceneId: string,
  nodeId: string,
  clipName: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Delete clip "${clipName}" on "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, SPRITE_ONLY);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        const remaining = (n.clips ?? []).filter((c) => c.name !== clipName);
        const { clips: _oldClips, defaultClip, ...rest } = n;
        const nextDefault = defaultClip === clipName ? undefined : defaultClip;
        return {
          ...rest,
          ...(remaining.length > 0 ? { clips: remaining } : {}),
          ...(nextDefault !== undefined ? { defaultClip: nextDefault } : {}),
        };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

export function createSetDefaultClipCommand(
  sceneId: string,
  nodeId: string,
  clipName: string | null,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: clipName ? `Set default clip "${clipName}"` : `Clear default clip`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, SPRITE_ONLY);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        if (clipName === null) {
          const { defaultClip: _removed, ...rest } = n;
          return rest;
        }
        return { ...n, defaultClip: clipName };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

export function createSetNineSliceCommand(
  sceneId: string,
  nodeId: string,
  nineSlice: NineSliceConfig | null,
): EditorCommand {
  if (nineSlice !== null) {
    if (
      !Number.isFinite(nineSlice.width) ||
      nineSlice.width <= 0 ||
      !Number.isFinite(nineSlice.height) ||
      nineSlice.height <= 0
    ) {
      throw new RangeError("NineSlice width and height must be > 0");
    }
    if (
      nineSlice.left < 0 ||
      nineSlice.right < 0 ||
      nineSlice.top < 0 ||
      nineSlice.bottom < 0
    ) {
      throw new RangeError("NineSlice insets must be >= 0");
    }
  }
  let prevScene: SceneDocument | null = null;
  return {
    label: nineSlice ? `Set nine-slice on "${nodeId}"` : `Clear nine-slice on "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, SPRITE_ONLY);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        if (nineSlice === null) {
          const { nineSlice: _removed, ...rest } = n;
          return rest;
        }
        return { ...n, nineSlice: { ...nineSlice } };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

export function createUpsertTweenCommand(
  sceneId: string,
  nodeId: string,
  tween: TweenConfig,
): EditorCommand {
  if (!tween.id || tween.id.length === 0) {
    throw new RangeError("Tween id must be non-empty");
  }
  if (tween.delaySec !== undefined && (!Number.isFinite(tween.delaySec) || tween.delaySec < 0)) {
    throw new RangeError(`Tween "${tween.id}" delaySec must be >= 0`);
  }
  if (tween.durationTicks !== undefined) {
    if (!Number.isInteger(tween.durationTicks) || tween.durationTicks < 1) {
      throw new RangeError(`Tween "${tween.id}" durationTicks must be an integer >= 1`);
    }
  } else if (
    tween.durationSec !== undefined &&
    (!Number.isFinite(tween.durationSec) || tween.durationSec <= 0)
  ) {
    throw new RangeError(`Tween "${tween.id}" durationSec must be > 0`);
  }
  let prevScene: SceneDocument | null = null;
  return {
    label: `Save tween "${tween.id}" on "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, ENTITY_TYPES);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        const existing = [...(n.tweens ?? [])];
        const idx = existing.findIndex((t) => t.id === tween.id);
        if (idx >= 0) {
          existing[idx] = { ...tween };
        } else {
          existing.push({ ...tween });
        }
        return { ...n, tweens: existing };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

export function createDeleteTweenCommand(
  sceneId: string,
  nodeId: string,
  tweenId: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Delete tween "${tweenId}" on "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, ENTITY_TYPES);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        const remaining = (n.tweens ?? []).filter((t) => t.id !== tweenId);
        const { tweens: _oldTweens, ...rest } = n;
        return remaining.length > 0 ? { ...rest, tweens: remaining } : rest;
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

const SOUND_COMPLEX_ONLY = new Set<string>(["SoundComplex"]);

export function createUpsertSoundStateCommand(
  sceneId: string,
  nodeId: string,
  stateName: string,
  config: SoundComplexStateConfig,
): EditorCommand {
  if (!stateName || stateName.length === 0) {
    throw new RangeError("SoundComplex state name must be non-empty");
  }
  if (!config.assetId || config.assetId.length === 0) {
    throw new RangeError(`SoundComplex state "${stateName}" requires an audio assetId`);
  }
  if (
    config.volume !== undefined &&
    (!Number.isFinite(config.volume) || config.volume < 0 || config.volume > 1)
  ) {
    throw new RangeError(`SoundComplex state "${stateName}" volume must be in [0, 1]`);
  }
  if (config.fadeMs !== undefined && (!Number.isFinite(config.fadeMs) || config.fadeMs < 0)) {
    throw new RangeError(`SoundComplex state "${stateName}" fadeMs must be >= 0`);
  }
  let prevScene: SceneDocument | null = null;
  return {
    label: `Save audio state "${stateName}" on "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, SOUND_COMPLEX_ONLY);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        const nextStates: Record<string, SoundComplexStateConfig> = {
          ...(n.states ?? {}),
          [stateName]: { ...config },
        };
        return { ...n, states: nextStates };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

export function createDeleteSoundStateCommand(
  sceneId: string,
  nodeId: string,
  stateName: string,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: `Delete audio state "${stateName}" on "${nodeId}"`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, SOUND_COMPLEX_ONLY);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        const nextStates: Record<string, SoundComplexStateConfig> = { ...(n.states ?? {}) };
        delete nextStates[stateName];
        const { states: _oldStates, initialState, ...rest } = n;
        const nextInitial = initialState === stateName ? undefined : initialState;
        return {
          ...rest,
          ...(Object.keys(nextStates).length > 0 ? { states: nextStates } : {}),
          ...(nextInitial !== undefined ? { initialState: nextInitial } : {}),
        };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}

export function createSetSoundInitialStateCommand(
  sceneId: string,
  nodeId: string,
  stateName: string | null,
): EditorCommand {
  let prevScene: SceneDocument | null = null;
  return {
    label: stateName ? `Set initial audio state "${stateName}"` : `Clear initial audio state`,
    apply(state) {
      const scene = getSceneOrThrow(state, sceneId);
      assertNodeType(scene, nodeId, SOUND_COMPLEX_ONLY);
      prevScene = scene;
      const nextRoot = mapTree(scene.root, (n) => {
        if (n.id !== nodeId) return n;
        if (stateName === null) {
          const { initialState: _removed, ...rest } = n;
          return rest;
        }
        return { ...n, initialState: stateName };
      });
      return replaceScene(state, sceneId, { ...scene, root: nextRoot });
    },
    revert(state) {
      return prevScene ? replaceScene(state, sceneId, prevScene) : state;
    },
  };
}
