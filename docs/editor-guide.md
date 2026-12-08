# TripleU Editor Guide

Complete reference for the TripleU desktop editor (`apps/editor`).

---

## 1. Welcome Screen

- **Create New Project:** Choose name, project directory (auto-slugified from the name), tick rate, viewport width/height (default `1920 × 1080`), scale mode (`letterbox`, `stretch`, `integer`), and pixel-art filtering.
- **Open Project:** Open an existing `project.u3proj` manifest or pick from **Recent Projects**.
- **Custom Welcome Logo:** Drop a `logo.svg` or `logo.png` into `apps/editor/src/assets/` to replace the default `3U` background watermark automatically.

---

## 2. Scene Editor

### Hierarchy Panel
- **Add Node:** Click **Add Node** (or right-click any parent node) to insert `Entity`, `EntitySprite`, `EntityTilingSprite`, `EntityText`, `Camera`, `CoreSys`, `CoreSysGrid`, `CoreSysGridSeq`, `SoundBasic`, or `SoundComplex`.
- **Asset Picker on Creation:** Adding `EntitySprite`, `EntityTilingSprite`, or `SoundBasic` opens a modal where you can pick an existing asset, import a new file with a custom **Project Relative Path**, or click **Skip (Empty)**.
- **Reparenting & Nesting:** Drag any child node onto another node to reparent it. Drag a scene from **File Manager** into the Hierarchy or Viewport to create a composable `SceneInstance`.
- **Drag-to-Delete:** Drag a node onto the red drop zone at the bottom of the Hierarchy to delete it. Confirmation is enabled by default and can be toggled in **Settings → Editor**.
- **Unselecting:** Click empty space in the Hierarchy or click the **Unselect** button in the Inspector header.

### Visual Viewport
- **Pan & Zoom:** Scroll wheel zooms (`25%`–`400%`). Middle-click drag or `Alt + Left-Drag` pans the camera. Click the zoom percentage button to reset the view.
- **Transform Tools:** Switch via the toolbar, customizable keyboard shortcuts (`Q` Select, `W` Move, `E` Rotate, `R` Scale), right-click menu, or **double-click the currently selected node** to cycle tools (`Select → Move → Rotate → Scale`).
- **Rotated Bounding Box & Selection:** The selection frame reflects actual sprite dimensions, zoom, and rotation.
- **Scale Behavior:**
  - **Default:** Independent width & height radial scaling in the node's local rotated space. Hovering over corner handles displays directional resize cursors (`nwse-resize`, `nesw-resize`, `ew-resize`, `ns-resize`).
  - **Hold `Shift`:** Locks width and height equally (uniform scaling).
- **Stepped Transforms (Hold `Ctrl` / `Cmd`):**
  - **Rotate:** Snaps to `5°` increments.
  - **Scale:** Snaps to `0.1` increments (combinable with `Shift`).
- **Spriteless & Grid Overlays:** `Camera` (`CAM`) and `Sound*` (`SND`) nodes display clear editor markers. `CoreSysGrid` and `CoreSysGridSeq` render live cell-grid overlays.

### Inspector Panel
- **Root Scene:** Configure the **Scene Background Color** (including alpha). In Edit Mode the color displays opaque for clarity; in Play Mode lower alpha renders with true transparency.
- **Transforms:** Position (`X`, `Y`), Rotation in **degrees (`°`)** (stored internally as radians in `.u3scene.json`), and `Scale X` / `Scale Y` (hidden for `Camera` nodes, which use `Zoom` with scale locked to `1`).
- **Grid Inspector:** Edit `offsetX`, `offsetY`, `cellWidth`, `cellHeight`, `cols`, `rows`, and `orientation` for `CoreSysGrid` / `CoreSysGridSeq`.
- **SceneInstance Overrides:** Inspect nested scene children, see overridden fields highlighted, revert individual fields or all overrides, or prune stale override paths.
- **Open in Object Editor:** Click the top-right **Object Editor** button on any non-root node to jump straight to its animation/audio configuration.

---

## 3. Object Editor

- **Spritesheet & Clips (`EntitySprite`):**
  - Toggle **Enable Spritesheet Slicing** and set `Cell W`, `Cell H`, `Margin`, and `Spacing`.
  - Add or edit clips with **Clip Name**, **Row**, **Frames (columns index)**, **FPS**, and **Playback Mode** (`loop`, `reset`, `stopAtLast`, `reverse`).
  - **Frames Range Syntax:** Enter comma-separated indices (`0,1,2,3`), inclusive ranges (`0-3`), reverse ranges (`3-0`), or mixed expressions (`0-2, 5, 4-2`).
  - **Live Preview:** Renders the actual sliced sprite texture on a transparent checkerboard canvas with Play/Pause, Step Frame, and Reset controls.
- **Nine-Slice (`EntitySprite`):** Configure `left`, `right`, `top`, `bottom`, `width`, `height` with a live slice guide preview.
- **Tiling & Text (`EntityTilingSprite`, `EntityText`):** Edit tile dimensions/scroll/scale/rotation or standard/bitmap text styling.
- **Transform Tweens:** Author deterministic tweens across position, scale, skew, pivot, anchor, tilePosition, rotation, and alpha with easing curve previews (`linear`, `easeIn`, `easeOut`, `easeInOut`, `quartIn`, `quartOut`, `bounce`).
- **Audio (`SoundBasic`, `SoundComplex`):** Configure bus routing, volume, loop, and `SoundComplex` declarative states (`onClipEnd`, `transitionMode`, `fadeMs`, `initialState`).

---

## 4. File Manager, Scripts & Project Details

- **File Manager:** Collapsible folder tree for textures, audio, and fonts, plus the **Scenes** list (create new scenes, open scenes, or drag scenes into the active scene to instance them). Renaming or moving an asset preserves all scene UUID references and regenerates `assets.gen.ts`.
- **Scripts:** Create `.ts` script files, open them in your configured external editor, and run **Rebuild & Check** to view TypeScript and determinism diagnostics.
- **Project Details:** Edit project name, tick rate, max catch-up ticks, viewport config, physics adapter (`simple`, `rapier`, `none`), determinism seed, and audio buses.

---

## 5. Settings, Shortcuts & Custom Icons

Open **Settings** from the Welcome screen or top toolbar:
- **General:** Theme (`Light` / `Night`, WCAG 2.1 AA compliant), Language (`en` / `es`), Autosave interval, Backup retention count, and **Documentation** button.
- **Editor:** External editor command, Auto-restart Play Mode on script change, Confirm before deleting nodes.
- **Shortcuts:** Click any binding and press a new key combination (or click **Reset to Defaults**):

| Action | Default Shortcut |
| :--- | :--- |
| Save Project | `Ctrl+S` |
| Undo | `Ctrl+Z` |
| Redo | `Ctrl+Y` |
| Import Asset | `Ctrl+I` |
| Select Tool | `Q` |
| Move Tool | `W` |
| Rotate Tool | `E` |
| Scale Tool | `R` |

### Custom Editor Icons
Drop `.svg` or `.png` files into `apps/editor/src/assets/icons/` matching any icon name below to override the built-in `@ant-design/icons` fallback across the Hierarchy, File Manager, top bar, and context menus:

- **Nodes:** `scene`, `sceneInstance`, `entity`, `sprite`, `tilingSprite`, `text`, `camera`, `coreSys`, `grid`, `sound`
- **Navigation / Files:** `folder`, `folderOpen`, `code`, `project`
- **Toolbar / Actions:** `save`, `undo`, `redo`, `play`, `export`, `settings`, `add`, `delete`
