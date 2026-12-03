import { describe, expect, it } from "vitest";
import { TimerManager } from "./TimerManager.js";

describe("TimerManager", () => {
  it("fires afterTicks once and everyTicks repeatedly", () => {
    const timers = new TimerManager();
    const log: string[] = [];

    timers.afterTicks(5, () => log.push("once@5"));
    timers.everyTicks(3, () => log.push("every3"));

    for (let t = 0; t <= 9; t++) {
      timers.tick(t);
    }

    expect(log).toEqual(["every3", "once@5", "every3", "every3"]);
  });

  it("fires due timers in monotonic handle order and honors same-tick cancellation", () => {
    const timers = new TimerManager();
    const order: string[] = [];

    let handleB = 0;
    timers.afterTicks(2, () => {
      order.push("A");
      timers.cancel(handleB);
    });
    handleB = timers.afterTicks(2, () => {
      order.push("B");
    });
    timers.afterTicks(2, () => {
      order.push("C");
    });

    timers.tick(0);
    timers.tick(1);
    timers.tick(2);

    expect(order).toEqual(["A", "C"]);
  });

  it("cancels timers by ownerId and validates tick count", () => {
    const timers = new TimerManager();
    const fired: string[] = [];

    timers.afterTicks(1, () => fired.push("n1"), "node_1");
    timers.afterTicks(1, () => fired.push("n2"), "node_2");
    timers.cancelByOwner("node_1");

    timers.tick(1);
    expect(fired).toEqual(["n2"]);

    expect(() => timers.afterTicks(0, () => {})).toThrow(RangeError);
    expect(() => timers.everyTicks(-2, () => {})).toThrow(RangeError);
    expect(() => timers.afterTicks(1.5, () => {})).toThrow(RangeError);
  });
});
