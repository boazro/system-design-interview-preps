import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPolicy } from "../src/domain/policy.js";
import { RedisRateLimitStore } from "../src/infra/RedisRateLimitStore.js";

/**
 * Runs only against a real Redis: `REDIS_URL=redis://localhost:6379 npm test`.
 * This is the test that actually proves cross-gateway atomicity — several
 * independent connections (standing in for separate gateway instances) race
 * on one key and the Lua script must admit exactly `limit`.
 */
const REDIS_URL = process.env.REDIS_URL;

describe.skipIf(!REDIS_URL)("RedisRateLimitStore (integration)", () => {
  const gateways: Redis[] = [];
  const keyPrefix = `rl-test:${process.pid}:${Date.now()}`;
  const policy = createPolicy(100, 60_000);

  beforeAll(() => {
    for (let i = 0; i < 4; i++) gateways.push(new Redis(REDIS_URL!));
  });

  afterAll(async () => {
    await Promise.all(gateways.map((g) => g.quit()));
  });

  it("admits exactly `limit` requests across concurrent gateway connections", async () => {
    const stores = gateways.map((g) => new RedisRateLimitStore(g));
    const key = `${keyPrefix}:race`;
    const decisions = await Promise.all(
      Array.from({ length: 400 }, (_, i) => stores[i % stores.length]!.consume(key, policy))
    );
    expect(decisions.filter((d) => d.allowed)).toHaveLength(100);
    const rejected = decisions.find((d) => !d.allowed)!;
    expect(rejected.retryAfterMs).toBeGreaterThan(0);
    expect(rejected.retryAfterMs).toBeLessThanOrEqual(600);
  });

  it("stores a single integer with a TTL equal to time-to-full", async () => {
    const key = `${keyPrefix}:ttl`;
    const decision = await new RedisRateLimitStore(gateways[0]!).consume(key, policy);
    expect(decision).toMatchObject({ allowed: true, remaining: 99 });

    const ttl = await gateways[0]!.pttl(key);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(600);
  });
});
