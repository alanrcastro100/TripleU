export interface PointerState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly down: boolean;
  readonly justPressed: boolean;
  readonly justReleased: boolean;
}

export interface RawPointerEvent {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly phase: "down" | "move" | "up" | "cancel";
}

export interface InputFrame {
  readonly tick: number;
  readonly keysDown: readonly string[];
  readonly pointers: readonly PointerState[];
  readonly axes: Readonly<Record<string, number>>;
}

export interface InputApi {
  bind(action: string, codes: readonly string[]): void;
  unbind(action: string): void;
  pressed(action: string): boolean;
  justPressed(action: string): boolean;
  justReleased(action: string): boolean;
  axis(negativeAction: string, positiveAction: string): number;
  readonly pointers: readonly PointerState[];
}

export interface CameraProjection {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rotation: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

interface RawPointerTracker {
  x: number;
  y: number;
  down: boolean;
  pressedSinceLatch: boolean;
  releasedSinceLatch: boolean;
}

function unprojectPoint(
  screenX: number,
  screenY: number,
  cam: CameraProjection,
): { worldX: number; worldY: number } {
  const dx = (screenX - cam.viewportWidth / 2) / cam.zoom;
  const dy = (screenY - cam.viewportHeight / 2) / cam.zoom;
  const cos = Math.cos(-cam.rotation);
  const sin = Math.sin(-cam.rotation);
  return {
    worldX: cam.x + dx * cos - dy * sin,
    worldY: cam.y + dx * sin + dy * cos,
  };
}

export class InputManager implements InputApi {
  private readonly bindings = new Map<string, string[]>();
  private readonly rawKeysDown = new Set<string>();
  private readonly transientKeysPressed = new Set<string>();
  private readonly rawPointers = new Map<number, RawPointerTracker>();
  private readonly rawAxes = new Map<string, number>();

  private prevKeysDown = new Set<string>();
  private currKeysDown = new Set<string>();
  private currFrame: InputFrame = Object.freeze({
    tick: -1,
    keysDown: Object.freeze([]),
    pointers: Object.freeze([]),
    axes: Object.freeze({}),
  });

  private recording: InputFrame[] | null = null;
  private replayFrames: readonly InputFrame[] | null = null;

  pushKeyDown(code: string): void {
    if (!this.rawKeysDown.has(code)) {
      this.transientKeysPressed.add(code);
    }
    this.rawKeysDown.add(code);
  }

  pushKeyUp(code: string): void {
    this.rawKeysDown.delete(code);
  }

  pushPointer(event: RawPointerEvent): void {
    let tracker = this.rawPointers.get(event.id);
    if (!tracker) {
      tracker = {
        x: event.x,
        y: event.y,
        down: false,
        pressedSinceLatch: false,
        releasedSinceLatch: false,
      };
      this.rawPointers.set(event.id, tracker);
    }

    tracker.x = event.x;
    tracker.y = event.y;

    if (event.phase === "down") {
      tracker.down = true;
      tracker.pressedSinceLatch = true;
    } else if (event.phase === "up" || event.phase === "cancel") {
      tracker.down = false;
      tracker.releasedSinceLatch = true;
    }
  }

  pushAxis(name: string, value: number): void {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Axis value must be a finite number, received ${String(value)}`);
    }
    const clamped = Math.max(-1, Math.min(1, value));
    this.rawAxes.set(name, clamped);
  }

  latch(tick: number, camera: CameraProjection): InputFrame {
    this.prevKeysDown = new Set(this.currKeysDown);

    if (this.replayFrames !== null) {
      const injected = this.replayFrames[tick] ?? {
        tick,
        keysDown: [],
        pointers: [],
        axes: {},
      };
      this.currKeysDown = new Set(injected.keysDown);
      this.currFrame = Object.freeze({
        tick,
        keysDown: Object.freeze([...injected.keysDown]),
        pointers: Object.freeze(injected.pointers.map((p) => Object.freeze({ ...p }))),
        axes: Object.freeze({ ...injected.axes }),
      });
      return this.currFrame;
    }

    // Include transient fast-taps so keydowns released before latch aren't dropped
    const mergedKeys = new Set<string>(this.rawKeysDown);
    for (const k of this.transientKeysPressed) {
      mergedKeys.add(k);
    }
    this.transientKeysPressed.clear();

    const sortedKeys = Array.from(mergedKeys).sort();
    this.currKeysDown = new Set(sortedKeys);

    const pointers: PointerState[] = [];
    const sortedPointerIds = Array.from(this.rawPointers.keys()).sort((a, b) => a - b);
    for (const id of sortedPointerIds) {
      const t = this.rawPointers.get(id)!;
      const { worldX, worldY } = unprojectPoint(t.x, t.y, camera);
      const isDown = t.down || t.pressedSinceLatch;
      pointers.push(
        Object.freeze({
          id,
          x: t.x,
          y: t.y,
          worldX,
          worldY,
          down: isDown,
          justPressed: t.pressedSinceLatch,
          justReleased: t.releasedSinceLatch,
        }),
      );
      t.pressedSinceLatch = false;
      t.releasedSinceLatch = false;
      if (!t.down) {
        this.rawPointers.delete(id);
      }
    }

    const axesObj: Record<string, number> = {};
    for (const key of Array.from(this.rawAxes.keys()).sort()) {
      axesObj[key] = this.rawAxes.get(key)!;
    }

    this.currFrame = Object.freeze({
      tick,
      keysDown: Object.freeze(sortedKeys),
      pointers: Object.freeze(pointers),
      axes: Object.freeze(axesObj),
    });

    if (this.recording !== null) {
      this.recording.push(this.currFrame);
    }

    return this.currFrame;
  }

  startRecording(): void {
    this.recording = [];
  }

  stopRecording(): readonly InputFrame[] {
    const out = this.recording ?? [];
    this.recording = null;
    return out;
  }

  loadReplay(frames: readonly InputFrame[]): void {
    this.replayFrames = frames;
  }

  clearReplay(): void {
    this.replayFrames = null;
  }

  reset(): void {
    this.bindings.clear();
    this.rawKeysDown.clear();
    this.transientKeysPressed.clear();
    this.rawPointers.clear();
    this.rawAxes.clear();
    this.prevKeysDown.clear();
    this.currKeysDown.clear();
    this.recording = null;
    this.replayFrames = null;
    this.currFrame = Object.freeze({
      tick: -1,
      keysDown: Object.freeze([]),
      pointers: Object.freeze([]),
      axes: Object.freeze({}),
    });
  }

  bind(action: string, codes: readonly string[]): void {
    if (!action || codes.length === 0) {
      throw new Error("Action name and codes must be non-empty");
    }
    this.bindings.set(action, [...codes]);
  }

  unbind(action: string): void {
    this.bindings.delete(action);
  }

  pressed(action: string): boolean {
    const codes = this.bindings.get(action);
    if (!codes) return false;
    return codes.some((c) => this.currKeysDown.has(c));
  }

  justPressed(action: string): boolean {
    const codes = this.bindings.get(action);
    if (!codes) return false;
    const nowDown = codes.some((c) => this.currKeysDown.has(c));
    const wasDown = codes.some((c) => this.prevKeysDown.has(c));
    return nowDown && !wasDown;
  }

  justReleased(action: string): boolean {
    const codes = this.bindings.get(action);
    if (!codes) return false;
    const nowDown = codes.some((c) => this.currKeysDown.has(c));
    const wasDown = codes.some((c) => this.prevKeysDown.has(c));
    return !nowDown && wasDown;
  }

  axis(negativeAction: string, positiveAction: string): number {
    return (this.pressed(positiveAction) ? 1 : 0) - (this.pressed(negativeAction) ? 1 : 0);
  }

  get pointers(): readonly PointerState[] {
    return this.currFrame.pointers;
  }
}
