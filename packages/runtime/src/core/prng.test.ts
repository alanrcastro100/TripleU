import { describe, expect, it } from "vitest";
import { createPrng, hash32 } from "./prng.js";

describe("prng", () => {
  it("produces identical sequences for identical seeds and keys", () => {
    const a = createPrng(hash32(1712345678, "player"));
    const b = createPrng(hash32(1712345678, "player"));

    const seqA = Array.from({ length: 100 }, () => a());
    const seqB = Array.from({ length: 100 }, () => b());

    expect(seqA).toEqual(seqB);
  });

  it("stays strictly in [0, 1) and varies across keys", () => {
    const rngA = createPrng(hash32(42, "node_a"));
    const rngB = createPrng(hash32(42, "node_b"));

    const firstA = rngA();
    const firstB = rngB();
    expect(firstA).not.toBe(firstB);

    for (let i = 0; i < 1000; i++) {
      const v = rngA();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
