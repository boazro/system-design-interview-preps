import { describe, expect, it } from "vitest";
import { SHORT_CODE_LENGTH, toShortCode } from "../src/domain/shortCode.js";

describe("toShortCode", () => {
  it("always produces a 7-character code", () => {
    for (const counterValue of [0, 1, 2, 1000, 999_999]) {
      expect(toShortCode(counterValue)).toHaveLength(SHORT_CODE_LENGTH);
    }
  });

  it("produces distinct codes for distinct counter values", () => {
    const codes = new Set(Array.from({ length: 1000 }, (_, i) => toShortCode(i)));
    expect(codes.size).toBe(1000);
  });

  it("is deterministic for a given counter value", () => {
    expect(toShortCode(42)).toBe(toShortCode(42));
  });
});
