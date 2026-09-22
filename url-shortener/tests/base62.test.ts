import { describe, expect, it } from "vitest";
import { decodeBase62, encodeBase62 } from "../src/domain/base62.js";

describe("encodeBase62", () => {
  it("encodes 0 as the first alphabet character", () => {
    expect(encodeBase62(0)).toBe("0");
  });

  it("encodes small values without padding", () => {
    expect(encodeBase62(61)).toBe("Z");
    expect(encodeBase62(62)).toBe("10");
  });

  it("round-trips through decode for a range of values", () => {
    const samples = [0, 1, 61, 62, 3844, 12345, 999_999, 56_800_235_583];
    for (const value of samples) {
      expect(decodeBase62(encodeBase62(value))).toBe(value);
    }
  });

  it("rejects negative and non-integer input", () => {
    expect(() => encodeBase62(-1)).toThrow(RangeError);
    expect(() => encodeBase62(1.5)).toThrow(RangeError);
  });
});

describe("decodeBase62", () => {
  it("rejects invalid characters", () => {
    expect(() => decodeBase62("abc!")).toThrow(RangeError);
  });
});
