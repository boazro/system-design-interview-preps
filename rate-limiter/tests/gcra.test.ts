import { describe, expect, it } from "vitest";
import { evaluateGcra } from "../src/domain/gcra.js";
import { createPolicy } from "../src/domain/policy.js";

const policy = createPolicy(100, 60_000); // T = 600ms
const T0 = 1_700_000_000_000;

/** Drives the pure algorithm the same way a store would. */
function run(times: number[]): { allowed: boolean[]; tat: number | null } {
  let tat: number | null = null;
  const allowed = times.map((now) => {
    const result = evaluateGcra(tat, now, policy);
    if (result.newTat !== null) tat = result.newTat;
    return result.decision.allowed;
  });
  return { allowed, tat };
}

describe("evaluateGcra", () => {
  it("allows a full burst of `limit` requests with no state", () => {
    const { allowed } = run(Array(100).fill(T0));
    expect(allowed.every(Boolean)).toBe(true);
  });

  it("rejects request limit+1 in the same instant with an exact retry-after", () => {
    let tat: number | null = null;
    for (let i = 0; i < 100; i++) tat = evaluateGcra(tat, T0, policy).newTat;

    const rejected = evaluateGcra(tat, T0, policy);
    expect(rejected.decision).toEqual({
      allowed: false,
      limit: 100,
      remaining: 0,
      resetAfterMs: 60_000,
      retryAfterMs: 600,
    });
    expect(rejected.newTat).toBeNull();
  });

  it("reports remaining quota that decreases by one per request", () => {
    const first = evaluateGcra(null, T0, policy);
    expect(first.decision.remaining).toBe(99);
    expect(first.decision.resetAfterMs).toBe(600);
    const second = evaluateGcra(first.newTat, T0, policy);
    expect(second.decision.remaining).toBe(98);
  });

  it("refills continuously: one request becomes available every T", () => {
    let tat: number | null = null;
    for (let i = 0; i < 100; i++) tat = evaluateGcra(tat, T0, policy).newTat;

    expect(evaluateGcra(tat, T0 + 599, policy).decision.allowed).toBe(false);
    expect(evaluateGcra(tat, T0 + 600, policy).decision.allowed).toBe(true);
  });

  it("does not let rejected requests push the retry time further out", () => {
    let tat: number | null = null;
    for (let i = 0; i < 100; i++) tat = evaluateGcra(tat, T0, policy).newTat;
    // A client hammering while limited...
    for (let i = 0; i < 1_000; i++) expect(evaluateGcra(tat, T0 + i % 500, policy).newTat).toBeNull();
    // ...still gets in exactly when Retry-After said it would.
    expect(evaluateGcra(tat, T0 + 600, policy).decision.allowed).toBe(true);
  });

  it("never admits more than limit + elapsed/T over any interval (no fixed-window boundary burst)", () => {
    // Fixed-window counters admit 2x limit around a boundary (100 at 0:59.9, 100 at 1:00.0).
    const times = [...Array(100).fill(T0 + 59_900), ...Array(100).fill(T0 + 60_000)];
    const { allowed } = run(times);
    expect(allowed.filter(Boolean).length).toBe(100);
  });

  it("forgets idle clients: a TAT in the past is equivalent to no state", () => {
    const stale = evaluateGcra(null, T0, policy).newTat;
    const later = T0 + 10 * 60_000;
    expect(evaluateGcra(stale, later, policy)).toEqual(evaluateGcra(null, later, policy));
  });
});

describe("createPolicy", () => {
  it.each([
    [0, 60_000],
    [1.5, 60_000],
    [100, 0],
  ])("rejects invalid limit=%s windowMs=%s", (limit, windowMs) => {
    expect(() => createPolicy(limit, windowMs)).toThrow(RangeError);
  });
});
