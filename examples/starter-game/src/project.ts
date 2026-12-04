import {
  DEFAULT_AUDIO_BUSES,
  parseProjectManifest,
  parseSceneDocument,
} from "@tripleu/runtime";
import { Assets } from "./assets.gen.js";

export const LAYER_PLAYER = 1;
export const LAYER_WALL = 2;
export const LAYER_GEM = 4;

export const starterManifest = parseProjectManifest({
  formatVersion: 1,
  name: "TripleU Starter Game",
  seed: 20260201,
  entrySceneId: Assets.scenes.arena,
  settings: {
    tickRate: 60,
    maxCatchUpTicks: 5,
    viewport: {
      width: 960,
      height: 540,
      scaleMode: "letterbox",
      pixelArt: true,
    },
    physics: {
      adapter: "simple",
    },
    audio: {
      buses: DEFAULT_AUDIO_BUSES,
    },
  },
  assets: {
    [Assets.textures.bgTile]: {
      key: "textures.bgTile",
      type: "texture",
      path: "procedural://bgTile",
    },
    [Assets.textures.player]: {
      key: "textures.player",
      type: "texture",
      path: "procedural://player",
    },
    [Assets.textures.wall]: {
      key: "textures.wall",
      type: "texture",
      path: "procedural://wall",
    },
    [Assets.textures.gem]: {
      key: "textures.gem",
      type: "texture",
      path: "procedural://gem",
    },
    [Assets.audio.pickup]: {
      key: "audio.pickup",
      type: "audio",
      path: "procedural://pickup",
    },
    [Assets.audio.bump]: {
      key: "audio.bump",
      type: "audio",
      path: "procedural://bump",
    },
  },
  scenes: {
    [Assets.scenes.arena]: {
      key: "scenes.arena",
      path: "scenes/arena.u3scene.json",
    },
  },
  scripts: {
    [Assets.scripts.playerController]: {
      key: "scripts.playerController",
      path: "scripts/player-controller.ts",
    },
    [Assets.scripts.gameController]: {
      key: "scripts.gameController",
      path: "scripts/game-controller.ts",
    },
  },
});

export const arenaSceneDoc = parseSceneDocument({
  formatVersion: 1,
  id: Assets.scenes.arena,
  name: "Arena",
  root: {
    id: "root",
    type: "Scene",
    name: "Arena",
    children: [
      {
        id: "cam_main",
        type: "Camera",
        name: "MainCamera",
        transform: { x: 480, y: 270 },
        zoom: 1,
        active: true,
      },
      {
        id: "bg_grid",
        type: "EntityTilingSprite",
        name: "Background",
        space: "world",
        zIndex: 0,
        transform: { x: 480, y: 270, anchorX: 0.5, anchorY: 0.5 },
        assetId: Assets.textures.bgTile,
        width: 960,
        height: 540,
        tint: 0x1a2634,
        alpha: 1,
      },
      {
        id: "arena_grid",
        type: "CoreSysGridSeq",
        name: "ArenaGrid",
        offsetX: 96,
        offsetY: 54,
        cellWidth: 48,
        cellHeight: 48,
        cols: 16,
        rows: 9,
        orientation: "horizontal",
        scripts: [{ scriptId: Assets.scripts.gameController }],
      },
      {
        id: "player",
        type: "EntitySprite",
        name: "Player",
        space: "world",
        zIndex: 20,
        transform: { x: 480, y: 270, anchorX: 0.5, anchorY: 0.5 },
        assetId: Assets.textures.player,
        tint: 0xffffff,
        alpha: 1,
        collider: {
          shape: "circle",
          radius: 16,
          isTrigger: false,
          isStatic: false,
          layer: LAYER_PLAYER,
          mask: LAYER_WALL | LAYER_GEM,
        },
        scripts: [
          {
            scriptId: Assets.scripts.playerController,
            props: { speed: 240 },
          },
        ],
      },
      {
        id: "hud_score",
        type: "EntityText",
        name: "ScoreLabel",
        space: "screen",
        zIndex: 100,
        transform: { x: 24, y: 18, anchorX: 0, anchorY: 0 },
        text: "Score: 0",
        mode: "standard",
        style: {
          fontFamily: "system-ui, -apple-system, sans-serif",
          fontSize: 24,
          fill: 0xf0f6fc,
          stroke: 0x0d1117,
          strokeWidth: 4,
        },
      },
      {
        id: "hud_hint",
        type: "EntityText",
        name: "HintLabel",
        space: "screen",
        zIndex: 100,
        transform: { x: 936, y: 22, anchorX: 1, anchorY: 0 },
        text: "WASD / Arrows / Touch to move",
        mode: "standard",
        style: {
          fontFamily: "system-ui, -apple-system, sans-serif",
          fontSize: 16,
          fill: 0x8b949e,
        },
      },
    ],
  },
});
