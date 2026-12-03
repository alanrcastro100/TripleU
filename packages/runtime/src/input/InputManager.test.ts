import { describe, expect, it } from "vitest";
import { InputManager, type CameraProjection } from "./InputManager.js";

const defaultCam: CameraProjection = {
  x: 640,
  y: 360,
  zoom: 1,
  rotation: 0,
  viewportWidth: 1280,
  viewportHeight: 720,
};

describe("InputManager", () => {
  it("tracks pressed, justPressed, justReleased, and axis across ticks", () => {
    const input = new InputManager();
    input.bind("left", ["KeyA"]);
    input.bind("right", ["KeyD"]);

    input.pushKeyDown("KeyD");
    input.latch(0, defaultCam);
    expect(input.pressed("right")).toBe(true);
    expect(input.justPressed("right")).toBe(true);
    expect(input.axis("left", "right")).toBe(1);

    // Mid-tick keyUp does not affect current tick
    input.pushKeyUp("KeyD");
    expect(input.pressed("right")).toBe(true);

    input.latch(1, defaultCam);
    expect(input.pressed("right")).toBe(false);
    expect(input.justReleased("right")).toBe(true);
    expect(input.axis("left", "right")).toBe(0);
  });

  it("preserves fast taps (down + up between ticks)", () => {
    const input = new InputManager();
    input.bind("jump", ["Space"]);

    input.pushKeyDown("Space");
    input.pushKeyUp("Space");

    input.latch(0, defaultCam);
    expect(input.pressed("jump")).toBe(true);
    expect(input.justPressed("jump")).toBe(true);

    input.latch(1, defaultCam);
    expect(input.pressed("jump")).toBe(false);
    expect(input.justReleased("jump")).toBe(true);
  });

  it("tracks multi-touch pointers and unprojects screen to world under camera pan/zoom", () => {
    const input = new InputManager();
    const cam: CameraProjection = {
      x: 100,
      y: 200,
      zoom: 2,
      rotation: 0,
      viewportWidth: 800,
      viewportHeight: 600,
    };

    input.pushPointer({ id: 2, x: 500, y: 300, phase: "down" });
    input.pushPointer({ id: 1, x: 400, y: 300, phase: "down" });

    input.latch(0, cam);
    expect(input.pointers.map((p) => p.id)).toEqual([1, 2]);
    expect(input.pointers[0]?.worldX).toBeCloseTo(100);
    expect(input.pointers[0]?.worldY).toBeCloseTo(200);
    expect(input.pointers[1]?.worldX).toBeCloseTo(150);
    expect(input.pointers[1]?.worldY).toBeCloseTo(200);
  });

  it("records and replays InputFrames deterministically while ignoring live input", () => {
    const input = new InputManager();
    input.bind("jump", ["Space"]);
    input.startRecording();

    input.pushKeyDown("Space");
    input.latch(0, defaultCam);
    input.pushKeyUp("Space");
    input.latch(1, defaultCam);

    const recorded = input.stopRecording();
    expect(recorded).toHaveLength(2);

    input.loadReplay(recorded);
    // Live input should be ignored in replay mode
    input.pushKeyDown("KeyX");
    input.latch(0, defaultCam);
    expect(input.pressed("jump")).toBe(true);
    input.latch(1, defaultCam);
    expect(input.pressed("jump")).toBe(false);
  });
});
