import { WebAudioBackend } from "@tripleu/audio-webaudio";
import { AssetRenderManager } from "@tripleu/renderer-pixi";
import { Engine, type RenderSnapshot } from "@tripleu/runtime";
import { Texture } from "pixi.js";
import { Assets } from "./assets.gen.js";
import { arenaSceneDoc, starterManifest } from "./project.js";
import GameController from "./scripts/game-controller.js";
import PlayerController from "./scripts/player-controller.js";

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  draw(ctx);
  return Texture.from(canvas);
}

function createToneBuffer(
  audioCtx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
): AudioBuffer {
  const sampleRate = audioCtx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = audioCtx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length;
    const freq = freqStart + (freqEnd - freqStart) * t;
    const env = Math.sin(Math.PI * (1 - t));
    phase += (2 * Math.PI * freq) / sampleRate;
    data[i] = Math.sin(phase) * env * 0.35;
  }
  return buffer;
}

async function bootstrap(): Promise<void> {
  const root = document.getElementById("game-root");
  if (!root) {
    throw new Error("Missing #game-root element");
  }

  const renderer = new AssetRenderManager({
    container: root,
    viewport: starterManifest.settings.viewport,
    backgroundColor: 0x0d1117,
  });
  await renderer.init();

  // Register procedural textures (zero external asset downloads required)
  renderer.registerTexture(
    Assets.textures.bgTile,
    makeCanvasTexture(48, 48, (ctx) => {
      ctx.fillStyle = "#16202c";
      ctx.fillRect(0, 0, 48, 48);
      ctx.strokeStyle = "#223244";
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 46, 46);
    }),
  );
  renderer.registerTexture(
    Assets.textures.wall,
    makeCanvasTexture(48, 48, (ctx) => {
      ctx.fillStyle = "#30363d";
      ctx.fillRect(2, 2, 44, 44);
      ctx.strokeStyle = "#484f58";
      ctx.lineWidth = 3;
      ctx.strokeRect(3.5, 3.5, 41, 41);
    }),
  );
  renderer.registerTexture(
    Assets.textures.player,
    makeCanvasTexture(36, 36, (ctx) => {
      ctx.fillStyle = "#58a6ff";
      ctx.beginPath();
      ctx.arc(18, 18, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f0f6fc";
      ctx.beginPath();
      ctx.moveTo(31, 18);
      ctx.lineTo(20, 11);
      ctx.lineTo(20, 25);
      ctx.closePath();
      ctx.fill();
    }),
  );
  renderer.registerTexture(
    Assets.textures.gem,
    makeCanvasTexture(28, 28, (ctx) => {
      ctx.fillStyle = "#f2cc60";
      ctx.beginPath();
      ctx.moveTo(14, 2);
      ctx.lineTo(26, 14);
      ctx.lineTo(14, 26);
      ctx.lineTo(2, 14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#fff3b0";
      ctx.lineWidth = 2;
      ctx.stroke();
    }),
  );

  // Set up Web Audio backend with mobile gesture-unlock & procedural tones
  const audioCtx = new AudioContext();
  const audioBackend = new WebAudioBackend({
    buses: starterManifest.settings.audio?.buses,
    audioContext: audioCtx,
  });
  audioBackend.registerBuffer(
    Assets.audio.pickup,
    createToneBuffer(audioCtx, 520, 980, 0.14),
  );
  audioBackend.registerBuffer(
    Assets.audio.bump,
    createToneBuffer(audioCtx, 150, 90, 0.08),
  );

  const engine = new Engine({
    manifest: starterManifest,
    scenes: { [arenaSceneDoc.id]: arenaSceneDoc },
    scripts: {
      [Assets.scripts.playerController]: PlayerController,
      [Assets.scripts.gameController]: GameController,
    },
    audioBackend,
  });

  let prevSnap: RenderSnapshot | null = null;
  let currSnap: RenderSnapshot | null = null;

  engine.onSnapshot((snap) => {
    prevSnap = currSnap;
    currSnap = snap;
  });

  // Prime first snapshot
  engine.stepTicks(1);

  // Wire keyboard input
  window.addEventListener("keydown", (e) => {
    engine.input.pushKeyDown(e.code);
  });
  window.addEventListener("keyup", (e) => {
    engine.input.pushKeyUp(e.code);
  });

  // Wire unified mouse + multi-touch pointer input
  const canvas = renderer.getCanvas();
  const pushPointer = (phase: "down" | "move" | "up" | "cancel", e: PointerEvent) => {
    const pt = renderer.clientToViewport(e.clientX, e.clientY);
    engine.input.pushPointer({
      id: e.pointerId,
      phase,
      x: pt.x,
      y: pt.y,
    });
  };
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pushPointer("down", e);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.buttons > 0 || e.pointerType !== "mouse") {
      pushPointer("move", e);
    }
  });
  canvas.addEventListener("pointerup", (e) => pushPointer("up", e));
  canvas.addEventListener("pointercancel", (e) => pushPointer("cancel", e));

  // Responsive viewport resize
  const handleResize = () => {
    renderer.resize(root.clientWidth || 960, root.clientHeight || 540);
  };
  window.addEventListener("resize", handleResize);
  handleResize();

  // Main render loop
  let lastTime = performance.now();
  const loop = (now: number) => {
    const dtSec = Math.min(0.25, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    engine.advance(dtSec);
    if (currSnap) {
      renderer.render(prevSnap, currSnap, engine.clock.alpha);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

void bootstrap();
