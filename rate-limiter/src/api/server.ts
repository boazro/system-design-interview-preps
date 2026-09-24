import { Redis } from "ioredis";
import { RateLimiter } from "../domain/rateLimiter.js";
import { FailoverRateLimitStore } from "../infra/FailoverRateLimitStore.js";
import { InMemoryRateLimitStore } from "../infra/InMemoryRateLimitStore.js";
import { RedisRateLimitStore } from "../infra/RedisRateLimitStore.js";
import { createApp } from "./app.js";

const PORT = Number(process.env.PORT ?? 3000);
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const TRUST_PROXY_HOPS = Number(process.env.TRUST_PROXY_HOPS ?? 0);

const redis = new Redis(REDIS_URL, {
  // Fail fast instead of queueing commands while disconnected: a queued
  // command is latency added to a user request. The failover store handles errors.
  enableOfflineQueue: false,
  maxRetriesPerRequest: 0,
});
redis.on("error", (err) => {
  console.error("Redis connection error:", err.message);
});

const store = new FailoverRateLimitStore(new RedisRateLimitStore(redis), new InMemoryRateLimitStore(), {
  timeoutMs: 50,
  cooldownMs: 5_000,
  onPrimaryFailure: (err) => {
    console.warn("rate limiter degraded to local mode:", err instanceof Error ? err.message : err);
  },
});

const app = createApp(new RateLimiter(store), { trustProxy: TRUST_PROXY_HOPS });

app.listen(PORT, () => {
  console.log(`rate-limiter gateway listening on http://localhost:${PORT}`);
});
