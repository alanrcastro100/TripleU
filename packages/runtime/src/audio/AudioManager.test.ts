import { describe, expect, it } from "vitest";
import { EventBus } from "../core/EventBus.js";
import { Engine } from "../Engine.js";
import { MissingAssetError } from "../serialization/errors.js";
import {
  parseProjectManifest,
  parseSceneDocument,
  type AudioBusConfig,
} from "../serialization/serializers.js";
import {
  AudioManager,
  UnknownAudioBusError,
  UnknownSoundError,
  type AudioTrackEndedPayload,
} from "./AudioManager.js";
import { RecordingAudioBackend } from "./RecordingAudioBackend.js";

describe("AudioManager & RecordingAudioBackend", () => {
  it("resolves buses by canonical id and editable name, throwing on unknown bus", () => {
    const backend = new RecordingAudioBackend();
    const audio = new AudioManager({ backend });

    expect(audio.resolveBusId("ch2")).toBe("ch2");
    expect(audio.resolveBusId("sfx")).toBe("ch2");
    expect(audio.resolveBusId("music")).toBe("ch1");
    expect(() => audio.resolveBusId("nonexistent")).toThrow(UnknownAudioBusError);
  });

  it('enforces onOverflow: "reject" when bus reaches maxConcurrent', () => {
    const backend = new RecordingAudioBackend();
    const buses: AudioBusConfig[] = [
      {
        id: "ch0",
        name: "master",
        volume: 1,
        mute: false,
        maxConcurrent: null,
        onOverflow: "stealOldest",
        effects: [],
      },
      {
        id: "ch2",
        name: "sfx",
        volume: 1,
        mute: false,
        maxConcurrent: 2,
        onOverflow: "reject",
        effects: [],
      },
    ];
    const audio = new AudioManager({ backend, buses });
    backend.clear();

    const v1 = audio.play("a1", { bus: "sfx" });
    const v2 = audio.play("a2", { bus: "ch2" });
    const v3 = audio.play("a3", { bus: "sfx" });

    expect(v1).toBe("voice_1");
    expect(v2).toBe("voice_2");
    expect(v3).toBeNull();
    expect(audio.getActiveVoiceCount("sfx")).toBe(2);

    const playCmds = backend.getCommands().filter((c) => c.type === "playVoice");
    expect(playCmds).toHaveLength(2);
  });

  it('enforces onOverflow: "stealOldest" by stopping oldest voice before playing new one', () => {
    const backend = new RecordingAudioBackend();
    const buses: AudioBusConfig[] = [
      {
        id: "ch1",
        name: "music",
        volume: 0.8,
        mute: false,
        maxConcurrent: 2,
        onOverflow: "stealOldest",
        effects: [],
      },
    ];
    const audio = new AudioManager({ backend, buses });
    backend.clear();

    const v1 = audio.play("track1", { bus: "music" });
    const v2 = audio.play("track2", { bus: "music" });
    const v3 = audio.play("track3", { bus: "music" });

    expect(v1).toBe("voice_1");
    expect(v2).toBe("voice_2");
    expect(v3).toBe("voice_3");
    expect(audio.getActiveVoiceCount("music")).toBe(2);

    const cmds = backend.getCommands();
    expect(cmds.map((c) => `${c.type}:${"voiceId" in c ? c.voiceId : ""}`)).toEqual([
      "playVoice:voice_1",
      "playVoice:voice_2",
      "stopVoice:voice_1",
      "playVoice:voice_3",
    ]);
  });

  it("allows unlimited concurrent voices on buses with maxConcurrent: null (ch0)", () => {
    const backend = new RecordingAudioBackend();
    const audio = new AudioManager({ backend });
    for (let i = 0; i < 25; i++) {
      expect(audio.play(`a${i}`, { bus: "ch0" })).not.toBeNull();
    }
    expect(audio.getActiveVoiceCount("master")).toBe(25);
  });

  it("frees slot and emits audio:trackEnded when simulateVoiceEnded fires", () => {
    const backend = new RecordingAudioBackend();
    const events = new EventBus();
    const ended: AudioTrackEndedPayload[] = [];
    events.on<AudioTrackEndedPayload>("audio:trackEnded", (p) => ended.push(p));

    const buses: AudioBusConfig[] = [
      {
        id: "ch2",
        name: "sfx",
        volume: 1,
        mute: false,
        maxConcurrent: 1,
        onOverflow: "reject",
        effects: [],
      },
    ];
    const audio = new AudioManager({ backend, buses, events });

    const v1 = audio.play("jump", { bus: "sfx" })!;
    expect(audio.play("jump2", { bus: "sfx" })).toBeNull();

    backend.simulateVoiceEnded(v1);
    expect(ended).toEqual([{ voiceId: v1, assetId: "jump", busId: "ch2" }]);
    expect(audio.getActiveVoiceCount("sfx")).toBe(0);

    // Slot is now free
    expect(audio.play("jump2", { bus: "sfx" })).toBe("voice_2");
  });

  it("supports stop, stopBus, stopAll, setBusVolume, setBusMute, and validates errors", () => {
    const backend = new RecordingAudioBackend();
    const manifest = parseProjectManifest({
      formatVersion: 1,
      name: "AudioTest",
      seed: 1,
      entrySceneId: "sc1",
      settings: {
        tickRate: 60,
        viewport: { width: 640, height: 360, scaleMode: "letterbox", pixelArt: false },
        physics: { adapter: "none" },
      },
      assets: {
        sfx_jump: { key: "audio.jump", type: "audio", path: "jump.ogg" },
        tex_player: { key: "textures.player", type: "texture", path: "player.png" },
      },
      scenes: { sc1: { key: "scenes.main", path: "main.u3scene.json" } },
      scripts: {},
    });

    const audio = new AudioManager({ backend, manifest });
    backend.clear();

    const v1 = audio.play("sfx_jump", { bus: "sfx", volume: 0.75 })!;
    const v2 = audio.play("sfx_jump", { bus: "ui" })!;
    audio.stop(v1, 50);
    expect(audio.getActiveVoiceCount("sfx")).toBe(0);
    audio.stopBus("ui");
    expect(audio.getActiveVoiceCount("ui")).toBe(0);

    audio.play("sfx_jump", { bus: "sfx" });
    audio.stopAll(10);
    expect(audio.getActiveVoiceCount("sfx")).toBe(0);

    audio.setBusVolume("music", 0.4);
    audio.setBusMute("music", true);
    expect(backend.getCommands()).toContainEqual({
      type: "setBusGain",
      busId: "ch1",
      volume: 0.4,
    });
    expect(backend.getCommands()).toContainEqual({
      type: "setBusMute",
      busId: "ch1",
      mute: true,
    });

    expect(v2).toBe("voice_2");
    expect(() => audio.play("missing_id")).toThrow(MissingAssetError);
    expect(() => audio.play("tex_player")).toThrow(MissingAssetError);
    expect(() => audio.setBusVolume("sfx", 1.5)).toThrow(RangeError);
    expect(() => audio.setBusVolume("sfx", -0.1)).toThrow(RangeError);
    expect(() => audio.transition("bgm_boss", "outro")).toThrow(UnknownSoundError);
  });

  it("autoplays SoundBasic on Engine scene load and stops it on dispose", () => {
    const backend = new RecordingAudioBackend();
    const manifest = parseProjectManifest({
      formatVersion: 1,
      name: "SoundNodeTest",
      seed: 1,
      entrySceneId: "sc1",
      settings: {
        tickRate: 60,
        viewport: { width: 640, height: 360, scaleMode: "letterbox", pixelArt: false },
        physics: { adapter: "none" },
      },
      assets: {
        bgm_main: { key: "audio.bgm", type: "audio", path: "bgm.ogg" },
      },
      scenes: { sc1: { key: "scenes.main", path: "main.u3scene.json" } },
      scripts: {},
    });

    const sceneDoc = parseSceneDocument({
      formatVersion: 1,
      id: "sc1",
      name: "Main",
      root: {
        id: "root",
        type: "Scene",
        children: [
          {
            id: "bgm",
            type: "SoundBasic",
            assetId: "bgm_main",
            busId: "music",
            volume: 0.6,
            loop: true,
            autoplay: true,
          },
        ],
      },
    });

    const engine = new Engine({
      manifest,
      scenes: { sc1: sceneDoc },
      audioBackend: backend,
    });

    const playCmd = backend.getCommands().find((c) => c.type === "playVoice");
    expect(playCmd).toEqual({
      type: "playVoice",
      voiceId: "voice_1",
      assetId: "bgm_main",
      busId: "ch1",
      opts: { volume: 0.6, loop: true },
    });

    engine.dispose();
    expect(backend.getCommands()).toContainEqual({
      type: "stopVoice",
      voiceId: "voice_1",
      fadeOutMs: 0,
    });
  });
});
