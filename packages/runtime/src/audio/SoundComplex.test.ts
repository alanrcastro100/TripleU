import { describe, expect, it } from "vitest";
import { Engine } from "../Engine.js";
import { Script } from "../scripting/Script.js";
import type { ScriptContext } from "../scripting/ScriptContext.js";
import { MissingAssetError, SchemaValidationError } from "../serialization/errors.js";
import {
  parseProjectManifest,
  parseSceneDocument,
  type ProjectManifest,
  type SceneDocument,
} from "../serialization/serializers.js";
import {
  UnknownSoundError,
  UnknownSoundStateError,
  type AudioStateChangedPayload,
} from "./AudioManager.js";
import { RecordingAudioBackend } from "./RecordingAudioBackend.js";

const AUDIO_INTRO = "9a1b7c62-2222-4a2b-8c3d-000000000001";
const AUDIO_LOOP = "9a1b7c62-2222-4a2b-8c3d-000000000002";
const AUDIO_COMBAT = "9a1b7c62-2222-4a2b-8c3d-000000000003";
const AUDIO_OUTRO = "9a1b7c62-2222-4a2b-8c3d-000000000004";
const SCRIPT_DIRECTOR = "e3c7d2a4-0d5f-4e33-b04c-333333333301";
const SCENE_BOSS = "c1a9f0e2-8b3d-4c11-9e2a-111111111111";

function makeManifest(): ProjectManifest {
  return parseProjectManifest({
    formatVersion: 1,
    name: "SoundComplex Test",
    seed: 123,
    entrySceneId: SCENE_BOSS,
    settings: {
      tickRate: 60,
      maxCatchUpTicks: 5,
      viewport: { width: 1280, height: 720, scaleMode: "letterbox", pixelArt: false },
      physics: { adapter: "none" },
    },
    assets: {
      [AUDIO_INTRO]: { key: "audio.bossIntro", type: "audio", path: "bgm/intro.ogg" },
      [AUDIO_LOOP]: { key: "audio.bossLoop", type: "audio", path: "bgm/loop.ogg" },
      [AUDIO_COMBAT]: { key: "audio.bossCombat", type: "audio", path: "bgm/combat.ogg" },
      [AUDIO_OUTRO]: { key: "audio.bossOutro", type: "audio", path: "bgm/outro.ogg" },
    },
    scenes: {
      [SCENE_BOSS]: { key: "scenes.boss", path: "scenes/boss.u3scene.json" },
    },
    scripts: {
      [SCRIPT_DIRECTOR]: { key: "scripts.director", path: "scripts/director.ts" },
    },
  });
}

function makeBossScene(): SceneDocument {
  return parseSceneDocument({
    formatVersion: 1,
    id: SCENE_BOSS,
    name: "Boss Arena",
    root: {
      id: "root",
      type: "Scene",
      children: [
        {
          id: "bgm_boss",
          type: "SoundComplex",
          name: "BossBGM",
          busId: "music",
          volume: 0.9,
          autoplay: true,
          initialState: "intro",
          states: {
            intro: { assetId: AUDIO_INTRO, loop: false, onClipEnd: "loop" },
            loop: { assetId: AUDIO_LOOP, loop: true },
            combat: { assetId: AUDIO_COMBAT, loop: true, fadeMs: 250 },
            outro: { assetId: AUDIO_OUTRO, loop: false, fadeMs: 300 },
          },
        },
        {
          id: "director",
          type: "Node",
          scripts: [{ scriptId: SCRIPT_DIRECTOR }],
        },
      ],
    },
  });
}

describe("SoundComplex state machine & AudioManager.transition()", () => {
  it("runs full intro -> loop -> combat -> outro lifecycle via RecordingAudioBackend", () => {
    const backend = new RecordingAudioBackend();

    class BossMusicDirector extends Script {
      override onTick(_dt: number, ctx: ScriptContext): void {
        if (ctx.tick === 2) {
          ctx.audio.transition("bgm_boss", "combat", { fadeMs: 250 });
        }
        if (ctx.tick === 4) {
          ctx.audio.transition("bgm_boss", "outro", { mode: "onClipEnd", fadeMs: 300 });
        }
      }
    }

    const engine = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_BOSS]: makeBossScene() },
      scripts: { [SCRIPT_DIRECTOR]: BossMusicDirector },
      audioBackend: backend,
    });

    const stateChanges: AudioStateChangedPayload[] = [];
    engine.events.on<AudioStateChangedPayload>("audio:stateChanged", (ev) =>
      stateChanges.push(ev),
    );

    // 1. Autoplay started "intro" as voice_1
    expect(engine.audio.getSoundComplexState("bgm_boss")).toBe("intro");
    const introPlay = backend
      .getCommands()
      .find((c) => c.type === "playVoice" && c.assetId === AUDIO_INTRO);
    expect(introPlay).toBeDefined();
    expect(introPlay?.type === "playVoice" && introPlay.voiceId).toBe("voice_1");

    // 2. Natural end of intro -> auto-transitions to "loop" (voice_2)
    backend.simulateVoiceEnded("voice_1");
    expect(engine.audio.getSoundComplexState("bgm_boss")).toBe("loop");
    expect(stateChanges[0]).toEqual({
      soundId: "bgm_boss",
      fromState: "intro",
      toState: "loop",
      voiceId: "voice_2",
    });

    // 3. Tick 2 -> immediate transition to "combat" (stops voice_2 with 250ms fade, starts voice_3)
    engine.stepTicks(3);
    expect(engine.audio.getSoundComplexState("bgm_boss")).toBe("combat");
    const stopLoop = backend
      .getCommands()
      .find((c) => c.type === "stopVoice" && c.voiceId === "voice_2");
    expect(stopLoop).toEqual({ type: "stopVoice", voiceId: "voice_2", fadeOutMs: 250 });
    const playCombat = backend
      .getCommands()
      .find((c) => c.type === "playVoice" && c.assetId === AUDIO_COMBAT);
    expect(playCombat?.type === "playVoice" && playCombat.opts.fadeInMs).toBe(250);

    // 4. Tick 4 -> queues "outro" with mode: "onClipEnd" (still in "combat" until voice_3 ends)
    engine.stepTicks(2);
    expect(engine.audio.getSoundComplexState("bgm_boss")).toBe("combat");

    // 5. Combat clip ends -> transitions to queued "outro" (voice_4)
    backend.simulateVoiceEnded("voice_3");
    expect(engine.audio.getSoundComplexState("bgm_boss")).toBe("outro");
    const playOutro = backend
      .getCommands()
      .find((c) => c.type === "playVoice" && c.assetId === AUDIO_OUTRO);
    expect(playOutro?.type === "playVoice" && playOutro.opts.fadeInMs).toBe(300);

    // 6. Outro finishes -> silent, no further playVoice
    const beforeOutroEnd = backend.getCommands().length;
    backend.simulateVoiceEnded("voice_4");
    expect(backend.getCommands().length).toBe(beforeOutroEnd);
    expect(engine.audio.getActiveVoiceCount("music")).toBe(0);

    engine.dispose();
  });

  it("throws UnknownSoundError, UnknownSoundStateError, MissingAssetError, and SchemaValidationError", () => {
    const backend = new RecordingAudioBackend();
    class NoopScript extends Script {}
    const engine = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_BOSS]: makeBossScene() },
      scripts: { [SCRIPT_DIRECTOR]: NoopScript },
      audioBackend: backend,
    });

    expect(() => engine.audio.transition("does_not_exist", "loop")).toThrow(UnknownSoundError);
    expect(() => engine.audio.transition("bgm_boss", "unknown_state")).toThrow(
      UnknownSoundStateError,
    );
    expect(() => engine.audio.transition("bgm_boss", "combat", { fadeMs: -10 })).toThrow(
      RangeError,
    );
    engine.dispose();

    // Missing audio asset in SoundComplex state
    const badScene = parseSceneDocument({
      formatVersion: 1,
      id: "bad_scene",
      name: "Bad",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "bgm",
            type: "SoundComplex",
            states: { intro: { assetId: "missing-audio-uuid" } },
          },
        ],
      },
    });
    expect(
      () =>
        new Engine({
          manifest: { ...makeManifest(), entrySceneId: "bad_scene" },
          scenes: { bad_scene: badScene },
          audioBackend: new RecordingAudioBackend(),
        }),
    ).toThrow(MissingAssetError);

    // Schema validation rejects invalid transitionMode
    expect(() =>
      parseSceneDocument({
        formatVersion: 1,
        id: "bad_schema",
        name: "Bad Schema",
        root: {
          id: "root",
          type: "Scene",
          children: [
            {
              id: "bgm",
              type: "SoundComplex",
              states: { intro: { assetId: AUDIO_INTRO, transitionMode: "bogus" } },
            },
          ],
        },
      }),
    ).toThrow(SchemaValidationError);
  });

  it("stops and unregisters SoundComplex voices cleanly on node destroy", () => {
    const backend = new RecordingAudioBackend();

    class Killer extends Script {
      override onTick(_dt: number, ctx: ScriptContext): void {
        if (ctx.tick === 1) {
          const bgm = ctx.scenes.findById("bgm_boss");
          if (bgm) ctx.scenes.destroy(bgm);
        }
      }
    }

    const engine = new Engine({
      manifest: makeManifest(),
      scenes: { [SCENE_BOSS]: makeBossScene() },
      scripts: { [SCRIPT_DIRECTOR]: Killer },
      audioBackend: backend,
    });

    expect(engine.audio.getActiveVoiceCount("music")).toBe(1);
    engine.stepTicks(2);
    expect(engine.audio.getActiveVoiceCount("music")).toBe(0);
    expect(engine.audio.getSoundComplexState("bgm_boss")).toBeNull();
    engine.dispose();
  });
});
