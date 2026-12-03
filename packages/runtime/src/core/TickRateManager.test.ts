import { describe, expect, it } from "vitest";
import { TickRateManager, type TickStepInfo } from "./TickRateManager.js";

describe("TickRateManager", () => {
  it("runs identical fixed ticks for 1.0s at 30, 60, and 144 simulated FPS", () => {
    const runAtFps = (fps: number): TickStepInfo[] => {
      const clock = new TickRateManager({ tickRate: 60, maxCatchUpTicks: 5 });
      const steps: TickStepInfo[] = [];
      for (let i = 0; i < fps; i++) {
        clock.advance(1 / fps, (info) => steps.push(info));
      }
      return steps;
    };

    const s30 = runAtFps(30);
    const s60 = runAtFps(60);
    const s144 = runAtFps(144);

    expect(s30).toHaveLength(60);
    expect(s60).toHaveLength(60);
    expect(s144).toHaveLength(60);
    expect(s30).toEqual(s60);
    expect(s60).toEqual(s144);
  });

  it("caps catch-up ticks on large lag spikes and resets excess accumulator", () => {
    const clock = new TickRateManager({ tickRate: 60, maxCatchUpTicks: 5 });
    const ticks: number[] = [];

    const executed = clock.advance(2.0, ({ tick }) => ticks.push(tick));
    expect(executed).toBe(5);
    expect(ticks).toEqual([0, 1, 2, 3, 4]);
    expect(clock.alpha).toBe(0);
  });

  it("does not advance when paused", () => {
    const clock = new TickRateManager({ tickRate: 60 });
    clock.paused = true;

    const executed = clock.advance(0.1, () => {
      throw new Error("should not tick while paused");
    });

    expect(executed).toBe(0);
    expect(clock.currentTick).toBe(0);
    expect(clock.alpha).toBe(0);
  });

  it("steps exact ticks deterministically via stepTicks", () => {
    const clock = new TickRateManager({ tickRate: 60 });
    const seen: number[] = [];
    clock.stepTicks(10, ({ tick }) => seen.push(tick));

    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(clock.currentTick).toBe(10);
    expect(clock.simTime).toBeCloseTo(10 / 60);
  });

  it("throws RangeError for invalid config or arguments", () => {
    expect(() => new TickRateManager({ tickRate: 10 })).toThrow(RangeError);
    expect(() => new TickRateManager({ tickRate: 300 })).toThrow(RangeError);
    expect(() => new TickRateManager({ maxCatchUpTicks: 0 })).toThrow(RangeError);
    expect(() => new TickRateManager({ maxCatchUpTicks: 1.5 })).toThrow(RangeError);

    const clock = new TickRateManager();
    expect(() => clock.advance(-0.1, () => {})).toThrow(RangeError);
    expect(() => clock.advance(Number.NaN, () => {})).toThrow(RangeError);
    expect(() => clock.stepTicks(-1, () => {})).toThrow(RangeError);
    expect(() => clock.stepTicks(1.5, () => {})).toThrow(RangeError);
  });
});
