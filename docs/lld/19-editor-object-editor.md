# LLD: Object Editor (Spritesheet Slicing, Animation Clips, Nine-Slice, Tiling/Text & Tweens)

- **Package / App:** `apps/editor` (Tauri v2 + React + TypeScript + Ant Design)
- **Status:** Frozen
- **Related Specs:** [`01-contracts.md`](../01-contracts.md), [`03-editor-spec.md`](../03-editor-spec.md), [`04-roadmap.md`](../04-roadmap.md)
- **Related ADRs:** [`ADR-001`](../adrs/ADR-001-package-split-and-seams.md), [`ADR-003`](../adrs/ADR-003-scene-graph-composition-and-nesting.md)
- **Depends On:** [`12-editor-shell-and-document.md`](12-editor-shell-and-document.md), [`14-editor-scene-viewport-and-inspector.md`](14-editor-scene-viewport-and-inspector.md), [`18-animation-system.md`](18-animation-system.md)

---

## 1. Purpose
Implements the **Object Editor** screen (US-O1) in `apps/editor`: pure undoable commands and live-preview state helpers for configuring `EntitySprite` spritesheet slicing, named animation clips with live playback preview, nine-slice panel insets, `EntityTilingSprite` tile offsets/scales, `EntityText` standard/bitmap font styles, and declarative transform tweens — plus updating `DocumentSnapshotProjector` so animated sprites render their sliced first frame in Edit Mode.

## 2. Public API Signatures

```ts
// apps/editor/src/core/object-editor.ts
// Pure Node-testable commands & preview helpers (zero React/DOM imports).

import type {
  FrameRect,
  NineSliceConfig,
  SpriteAnimClip,
  SpritesheetConfig,
  TweenConfig,
} from "@tripleu/runtime";
import type { EditorCommand } from "./EditorDocument.js";

export interface PreviewPlaybackState {
  readonly frameIndex: number;
  readonly accumulatorSec: number;
  readonly playing: boolean;
  readonly frameRect: FrameRect;
}

/**
 * Pure deterministic single-step preview helper for Object Editor animation playback.
 * Uses `@tripleu/runtime`'s `computeFrameRect` so preview matches runtime frame-for-frame.
 */
export function createPreviewState(
  sheet: SpritesheetConfig,
  clip: SpriteAnimClip,
): PreviewPlaybackState;

export function stepPreviewState(
  state: PreviewPlaybackState,
  sheet: SpritesheetConfig,
  clip: SpriteAnimClip,
  dtSec: number,
): PreviewPlaybackState;

/** Computes all sliced cell rectangles that fit inside `(textureWidth, textureHeight)`. */
export function computeSpritesheetCells(
  sheet: SpritesheetConfig,
  textureWidth: number,
  textureHeight: number,
): readonly { readonly col: number; readonly row: number; readonly rect: FrameRect }[];

/** Undoable EditorCommand factories for Object Editor authoring: */
export function createSetSpritesheetCommand(
  sceneId: string,
  nodeId: string,
  spritesheet: SpritesheetConfig | null,
): EditorCommand;

export function createUpsertAnimClipCommand(
  sceneId: string,
  nodeId: string,
  clip: SpriteAnimClip,
): EditorCommand;

export function createDeleteAnimClipCommand(
  sceneId: string,
  nodeId: string,
  clipName: string,
): EditorCommand;

export function createSetDefaultClipCommand(
  sceneId: string,
  nodeId: string,
  clipName: string | null,
): EditorCommand;

export function createSetNineSliceCommand(
  sceneId: string,
  nodeId: string,
  nineSlice: NineSliceConfig | null,
): EditorCommand;

export function createUpsertTweenCommand(
  sceneId: string,
  nodeId: string,
  tween: TweenConfig,
): EditorCommand;

export function createDeleteTweenCommand(
  sceneId: string,
  nodeId: string,
  tweenId: string,
): EditorCommand;
```

```ts
// apps/editor/src/components/ObjectEditorPanel.tsx

import type {
  ProjectManifest,
  SceneDocument,
  SerializedNode,
  NineSliceConfig,
  SpriteAnimClip,
  SpritesheetConfig,
  TweenConfig,
} from "@tripleu/runtime";
import type { EditorI18n } from "../i18n/i18n.js";

export interface ObjectEditorPanelProps {
  readonly i18n: EditorI18n;
  readonly manifest: ProjectManifest;
  readonly scene: SceneDocument;
  readonly selectedNodeId: string | null;
  readonly onSelectNode: (nodeId: string | null) => void;
  readonly onUpdateNode: (nodeId: string, patch: Partial<SerializedNode>, label?: string) => void;
  readonly onSetSpritesheet: (nodeId: string, sheet: SpritesheetConfig | null) => void;
  readonly onUpsertClip: (nodeId: string, clip: SpriteAnimClip) => void;
  readonly onDeleteClip: (nodeId: string, clipName: string) => void;
  readonly onSetDefaultClip: (nodeId: string, clipName: string | null) => void;
  readonly onSetNineSlice: (nodeId: string, nineSlice: NineSliceConfig | null) => void;
  readonly onUpsertTween: (nodeId: string, tween: TweenConfig) => void;
  readonly onDeleteTween: (nodeId: string, tweenId: string) => void;
}
```

## 3. Data Structures & State
- **Edit-Mode Projection (`DocumentSnapshotProjector`):**
  - When projecting an `EntitySprite` that has `spritesheet` and a matching `defaultClip` (or first clip in `clips`), computes `frameRect = computeFrameRect(spritesheet, clip.frames[0], clip.row)` and attaches `anim: { clip: clip.name, frame: clip.frames[0], frameRect }` onto `SpriteRenderItem`.
  - Nine-slice (`node.nineSlice`) is already projected onto `SpriteRenderItem` and rendered via `PIXI.NineSliceSprite` in `AssetRenderManager`.
- **Object Editor Screen (`ObjectEditorPanel`):**
  - Top-level navigation tab **"Object Editor"** in `App.tsx` (alongside Scene Editor, File Manager, Scripts, Project Details).
  - Header bar includes a node selector listing all editable `Entity` / `EntitySprite` / `EntityTilingSprite` / `EntityText` nodes in the active scene (synced with `selection`).
  - Contextual sub-tabs:
    1. **Spritesheet & Clips (`EntitySprite`):**
       - Toggleable `SpritesheetConfig` (`cellWidth`, `cellHeight`, `margin`, `spacing`, `columns`).
       - Named clips list with Add/Edit/Delete (`name`, `row`, comma-separated `frames`, `fps`, `mode: loop | reset | stopAtLast | reverse`, and "Default Clip" toggle).
       - Live SVG/canvas preview box displaying the current sliced `frameRect`, frame index readout, and **Play / Pause / Step Frame / Reset** controls driven by `stepPreviewState()`.
    2. **Nine-Slice (`EntitySprite`):**
       - Toggleable `NineSliceConfig` (`left`, `right`, `top`, `bottom`, `width`, `height`) with a scaled SVG 9-region inset preview showing the exact slice guide lines.
    3. **Tiling / Text (`EntityTilingSprite` / `EntityText`):**
       - For `EntityTilingSprite`: `width`, `height`, `tilePositionX/Y`, `tileScaleX/Y`, `tileRotation`.
       - For `EntityText`: `text`, `mode` (`standard` | `bitmap`), `fontAssetId`, and `style` (`fontFamily`, `fontSize`, `fill`, `align`, `wordWrapWidth`, `lineHeight`, `letterSpacing`, `stroke`, `strokeWidth`).
    4. **Transform Tweens (any `Entity`):**
       - Declarative `TweenConfig[]` table with Add/Edit/Delete (`id`, separated **Transform** type dropdown + **Axis** `X`/`Y` radio selector, `from`, `to`, `durationSec` in seconds, `delaySec` in seconds, `easing` including `linear`/`easeIn`/`easeOut`/`easeInOut`/`quartIn`/`quartOut`/`bounce`, `loop`, `autoplay`) and live easing curve SVG preview.

## 4. Invariants
1. **Frame-for-frame runtime parity:** `stepPreviewState` and `DocumentSnapshotProjector` both call `@tripleu/runtime`'s `computeFrameRect` and `evaluateEasing` — zero duplicated slicing or easing math in `apps/editor`.
2. **Undo/Redo consistency:** Every spritesheet, clip, default-clip, nine-slice, and tween mutation is an undoable `EditorCommand` that cleanly restores prior state on `undo()`.
3. **Clean JSON removal:** Clearing `spritesheet`, `nineSlice`, or deleting the last clip/tween removes the optional key from `SerializedNode` so `.u3scene.json` stays minimal.
4. **Zero hardcoded UI strings:** All Object Editor labels, tooltips, and controls go through `i18n.t(...)` keys in `en.json` and `es.json`.

## 5. Error Behavior

| Condition | Error Type | Message / Context |
|---|---|---|
| `createUpsertAnimClipCommand` with empty `name`, empty `frames`, or `fps <= 0` | `RangeError` | Includes clip name and invalid field |
| `createSetSpritesheetCommand` with `cellWidth <= 0` or `cellHeight <= 0` | `RangeError` | Includes received dimensions |
| `createSetNineSliceCommand` with `width <= 0`, `height <= 0`, or negative insets | `RangeError` | Includes invalid field |
| `createUpsertTweenCommand` with empty `id` or non-positive duration | `RangeError` | Includes tween ID and invalid duration |
| Command targeting a missing node or incompatible node type (e.g. nine-slice on `CoreSys`) | `Error` | Includes `nodeId` and actual `node.type` |

## 6. Example Usage

```ts
doc.execute(
  createSetSpritesheetCommand(sceneId, "hero", {
    cellWidth: 32,
    cellHeight: 32,
    margin: 0,
    spacing: 0,
  }),
);
doc.execute(
  createUpsertAnimClipCommand(sceneId, "hero", {
    name: "idle",
    frames: [0, 1, 2, 3],
    row: 0,
    fps: 8,
    mode: "loop",
  }),
);
doc.execute(createSetDefaultClipCommand(sceneId, "hero", "idle"));
```

## 7. Non-Goals
- Audio state-machine authoring (`SoundComplex` in Object Editor — deferred to v0.6 per roadmap).
- External Aseprite/TexturePacker JSON importer (post-v1.0 convenience).

## 8. Acceptance Tests (Vitest)
Colocated in `apps/editor/src/core/object-editor.test.ts`:
- [ ] `createSetSpritesheetCommand`, `createUpsertAnimClipCommand`, `createDeleteAnimClipCommand`, and `createSetDefaultClipCommand` apply and revert cleanly through `EditorDocument` undo/redo, and reject invalid dimensions/FPS.
- [ ] `createSetNineSliceCommand` sets and clears nine-slice insets cleanly with undo/redo and rejects negative insets or non-positive dimensions.
- [ ] `createUpsertTweenCommand` and `createDeleteTweenCommand` author/update/remove declarative tweens cleanly with undo/redo.
- [ ] `createPreviewState` + `stepPreviewState` advances frames deterministically across `loop`, `reset`, `stopAtLast`, and `reverse` modes matching `@tripleu/runtime`.
- [ ] `computeSpritesheetCells` returns exact grid cell rectangles accounting for `margin` and `spacing`.
- [ ] `DocumentSnapshotProjector` emits `SpriteRenderItem.anim.frameRect` and `nineSlice` for authored `EntitySprite` nodes in Edit Mode.
