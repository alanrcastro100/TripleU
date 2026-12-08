# Getting Started with TripleU

This guide walks you through installing TripleU, creating your first project in the Editor, writing a deterministic TypeScript script, testing in Play-in-Editor, and exporting your game.

## Option A: Install the Standalone Desktop Editor (Recommended)

No Node.js, pnpm, or command line is required:

1. Download the installer for your OS from [**GitHub Releases**](https://github.com/alanrcastro100/TripleU/releases):
   - **Windows:** `.exe` (NSIS) or `.msi`
   - **macOS:** `.dmg` (Apple Silicon or Intel)
   - **Linux:** `.AppImage` or `.deb`
2. Run the installer and open **TripleU Editor** directly from your desktop / Applications menu.

---

## Option B: Build or Run from Source

### Prerequisites

- **Node.js** `>= 20`
- **pnpm** `>= 9`
- *(Required for standalone desktop builds)* **Rust** (`rustup`) + **Tauri v2 prerequisites**

### 1. Install & Build

```bash
git clone https://github.com/alanrcastro100/TripleU.git
cd TripleU
pnpm install
pnpm build
```

### 2. Build Standalone Desktop Executable & Installer

```bash
pnpm build:editor
```

This compiles the native Tauri v2 desktop binary and platform installers into `apps/editor/src-tauri/target/release/bundle/` (and the standalone executable at `apps/editor/src-tauri/target/release/tripleu-editor.exe` on Windows).

### 3. (Optional) Run in Dev Mode

For fast browser-based UI development:

```bash
pnpm --filter @tripleu/editor dev
```

For the native Tauri v2 desktop window with hot reload:

```bash
pnpm --filter @tripleu/editor tauri dev
```

## 3. Create a New Project

1. On the **Welcome** screen, click **Create New Project**.
2. Enter a **Project Name** (the **Project Directory** slug updates automatically).
3. Configure **Tick Rate** (default `60` Hz), **Viewport Width / Height** (default `1920 × 1080`), **Scale Mode** (`letterbox`, `stretch`, or `integer`), and **Pixel Art** (nearest-neighbor filtering).
4. Click **Create**. TripleU scaffolds `project.u3proj`, `scenes/main.u3scene.json` (with a `MainCamera`), `assets.gen.ts`, and `tsconfig.json`.

## 4. Import Assets & Build a Scene

1. In the **Scene Editor**, click **Add Node** in the Hierarchy panel and choose **EntitySprite**.
2. In the **Asset Picker** modal, either pick an existing texture or drag-and-drop a `.png` / `.webp` / `.svg` file directly, adjust its **Project Relative Path** if desired, and click **Add Node**.
3. Position, rotate, or scale the sprite in the **Visual Viewport** (or type exact values in the **Inspector**).
4. Open the **File Manager** tab anytime to organize assets into folders, rename/move assets (all scene UUID references and `assets.gen.ts` update automatically), or create additional scenes.

## 5. Attach a Deterministic Script

1. Open the **Scripts** tab and click **New Script (.ts)** (e.g. `scripts/PlayerController.ts`).
2. Click **Open in External IDE** to edit the script:

```ts
import { Script, type EntitySprite, type ScriptContext } from "@tripleu/runtime";

export class PlayerController extends Script<EntitySprite> {
  private speed = 240;

  override onTick(dt: number, ctx: ScriptContext): void {
    let dx = 0;
    let dy = 0;
    if (ctx.input.isKeyDown("KeyA") || ctx.input.isKeyDown("ArrowLeft")) dx -= 1;
    if (ctx.input.isKeyDown("KeyD") || ctx.input.isKeyDown("ArrowRight")) dx += 1;
    if (ctx.input.isKeyDown("KeyW") || ctx.input.isKeyDown("ArrowUp")) dy -= 1;
    if (ctx.input.isKeyDown("KeyS") || ctx.input.isKeyDown("ArrowDown")) dy += 1;

    this.node.transform.x += dx * this.speed * dt;
    this.node.transform.y += dy * this.speed * dt;
  }
}
```

> **Determinism Rule:** Never call `Math.random()`, `Date.now()`, `performance.now()`, or `setTimeout()` inside scripts. Always use `ctx.rng()`, `ctx.timers`, and fixed `dt`.

3. Return to the **Scene Editor**, select your sprite, and attach the script in the **Inspector**.

## 6. Play-in-Editor & Export

- Click **Play** in the top toolbar to run your scene immediately inside the editor with Pause, Resume, Step 1 Tick, and the Play Console.
- Click **Export** in the top toolbar to choose:
  - **Web Bundle (`dist/web/`)** — standalone static web build (tree-shaken, mobile-ready).
  - **Desktop Installer (Tauri v2)** — Windows `.msi`/NSIS, Linux `.AppImage`/`.deb`, macOS `.dmg` config & runner bundle.
  - **Steam-Ready Portable Folder** — unpacked folder ready for SteamPipe upload.
