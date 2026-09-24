import { describe, expect, it } from "vitest";
import { createPolicy } from "../src/domain/policy.js";
import { buildRateLimitKey, RateLimiter } from "../src/domain/rateLimiter.js";
import { InMemoryRateLimitStore } from "../src/infra/InMemoryRateLimitStore.js";

const alice = { kind: "account", accountId: "alice" } as const;
const bob = { kind: "account", accountId: "bob" } as const;

function exhaust(limiter: RateLimiter, identity: typeof alice, routeId: string, n: number) {
  return Promise.all(Array.from({ length: n }, () => limiter.check(identity, routeId)));
}

describe("RateLimiter", () => {
  it("builds distinct keys for account vs ip identities", () => {
    expect(buildRateLimitKey(alice, "items.list")).toBe("rl:a:alice:items.list");
    expect(buildRateLimitKey({ kind: "ip", ip: "10.0.0.1" }, "items.list")).toBe("rl:i:10.0.0.1:items.list");
  });

  it("admits exactly `limit` of many concurrent requests (no check-then-set race)", async () => {
    const limiter = new RateLimiter(new InMemoryRateLimitStore(() => 0));
    const decisions = await exhaust(limiter, alice, "items.list", 250);
    expect(decisions.filter((d) => d.allowed)).toHaveLength(100);
  });

  it("isolates quota per API and per identity", async () => {
    const limiter = new RateLimiter(new InMemoryRateLimitStore(() => 0));
    await exhaust(limiter, alice, "items.list", 100);

    expect((await limiter.check(alice, "items.list")).allowed).toBe(false);
    expect((await limiter.check(alice, "orders.create")).allowed).toBe(true);
    expect((await limiter.check(bob, "items.list")).allowed).toBe(true);
  });

  it("applies per-route policy overrides", async () => {
    const limiter = new RateLimiter(
      new InMemoryRateLimitStore(() => 0),
      new Map([["orders.create", createPolicy(5, 60_000)]])
    );
    const decisions = await exhaust(limiter, alice, "orders.create", 6);
    expect(decisions.map((d) => d.allowed)).toEqual([true, true, true, true, true, false]);
  });
});

describe("InMemoryRateLimitStore", () => {
  it("sweeps entries whose bucket has fully refilled", async () => {
    let now = 0;
    const store = new InMemoryRateLimitStore(() => now);
    const policy = createPolicy(100, 60_000);
    await store.consume("a", policy);
    await store.consume("b", policy);
    expect(store.size).toBe(2);

    now = 600; // one emission interval: both buckets full again
    store.sweep();
    expect(store.size).toBe(0);
  });
});
