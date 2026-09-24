import { describe, expect, it, vi } from "vitest";
import { DEFAULT_POLICY } from "../src/domain/policy.js";
import type { RateLimitDecision, RateLimitStore } from "../src/domain/ports.js";
import { FailoverRateLimitStore } from "../src/infra/FailoverRateLimitStore.js";
import { InMemoryRateLimitStore } from "../src/infra/InMemoryRateLimitStore.js";

const ok: RateLimitDecision = { allowed: true, limit: 100, remaining: 42, resetAfterMs: 1, retryAfterMs: 0 };

function stubStore(impl: () => Promise<RateLimitDecision>): RateLimitStore & { calls: number } {
  const store = {
    calls: 0,
    consume: () => {
      store.calls++;
      return impl();
    },
  };
  return store;
}

describe("FailoverRateLimitStore", () => {
  it("uses the primary when healthy", async () => {
    const primary = stubStore(async () => ok);
    const store = new FailoverRateLimitStore(primary, new InMemoryRateLimitStore(), { timeoutMs: 50, cooldownMs: 1_000 });
    expect(await store.consume("k", DEFAULT_POLICY)).toBe(ok);
  });

  it("falls back to local limiting when the primary errors, and still enforces the limit", async () => {
    const onPrimaryFailure = vi.fn();
    const primary = stubStore(() => Promise.reject(new Error("ECONNREFUSED")));
    const store = new FailoverRateLimitStore(primary, new InMemoryRateLimitStore(() => 0), {
      timeoutMs: 50,
      cooldownMs: 1_000,
      clock: () => 0,
      onPrimaryFailure,
    });

    const decisions: RateLimitDecision[] = [];
    for (let i = 0; i < 150; i++) decisions.push(await store.consume("k", DEFAULT_POLICY));
    expect(decisions.filter((d) => d.allowed)).toHaveLength(100);
    // Only the first failure reaches the primary; the open circuit short-circuits the rest.
    expect(onPrimaryFailure).toHaveBeenCalledOnce();
    expect(primary.calls).toBe(1);
  });

  it("times out a slow primary instead of adding its latency to the request", async () => {
    const primary = stubStore(() => new Promise(() => {})); // hangs forever
    const store = new FailoverRateLimitStore(primary, new InMemoryRateLimitStore(), { timeoutMs: 20, cooldownMs: 1_000 });

    const started = performance.now();
    const decision = await store.consume("k", DEFAULT_POLICY);
    expect(decision.allowed).toBe(true);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("opens the circuit for cooldownMs, then probes the primary again", async () => {
    let now = 0;
    let healthy = false;
    const primary = stubStore(() => (healthy ? Promise.resolve(ok) : Promise.reject(new Error("down"))));
    const store = new FailoverRateLimitStore(primary, new InMemoryRateLimitStore(() => now), {
      timeoutMs: 50,
      cooldownMs: 5_000,
      clock: () => now,
    });

    await store.consume("k", DEFAULT_POLICY);
    expect(store.isDegraded).toBe(true);
    await store.consume("k", DEFAULT_POLICY);
    expect(primary.calls).toBe(1); // circuit open: primary not hit again

    healthy = true;
    now = 5_000;
    expect(await store.consume("k", DEFAULT_POLICY)).toBe(ok);
    expect(store.isDegraded).toBe(false);
  });
});
