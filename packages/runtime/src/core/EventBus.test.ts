import { describe, expect, it } from "vitest";
import { EventBus, EventRecursionError } from "./EventBus.js";

describe("EventBus", () => {
  it("invokes listeners in registration order and respects once()", () => {
    const bus = new EventBus();
    const calls: string[] = [];

    bus.on("test:ping", () => calls.push("a"));
    bus.once("test:ping", () => calls.push("b-once"));
    bus.on("test:ping", () => calls.push("c"));

    bus.emit("test:ping");
    bus.emit("test:ping");

    expect(calls).toEqual(["a", "b-once", "c", "a", "c"]);
  });

  it("handles mid-emit unsubscribe and subscribe deterministically", () => {
    const bus = new EventBus();
    const calls: string[] = [];

    const unsubB = bus.on("e", () => calls.push("b"));
    bus.off("e", () => {}); // no-op
    bus.clear();

    let cancelDownstream: (() => void) | null = null;
    bus.on("e", () => {
      calls.push("first");
      cancelDownstream?.();
      bus.on("e", () => calls.push("added-during-emit"));
    });
    cancelDownstream = bus.on("e", () => calls.push("removed-downstream"));
    void unsubB;

    bus.emit("e");
    expect(calls).toEqual(["first"]);

    bus.emit("e");
    expect(calls).toEqual(["first", "first", "added-during-emit"]);
  });

  it("throws EventRecursionError when depth exceeds MAX_DEPTH and recovers", () => {
    const bus = new EventBus();
    bus.on("loop:a", () => bus.emit("loop:b"));
    bus.on("loop:b", () => bus.emit("loop:a"));

    expect(() => bus.emit("loop:a")).toThrow(EventRecursionError);

    // Bus remains usable after unwinding
    let ok = false;
    bus.on("safe:event", () => {
      ok = true;
    });
    bus.emit("safe:event");
    expect(ok).toBe(true);
  });

  it("removes only subscriptions matching ownerId", () => {
    const bus = new EventBus();
    const calls: string[] = [];

    bus.on("ev", () => calls.push("owner1"), "node_1");
    bus.on("ev", () => calls.push("owner2"), "node_2");

    bus.removeByOwner("node_1");
    bus.emit("ev");

    expect(calls).toEqual(["owner2"]);
  });
});
