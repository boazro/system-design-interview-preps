import type { Redis } from "ioredis";
import { emissionIntervalMs, type RateLimitPolicy } from "../domain/policy.js";
import type { RateLimitDecision, RateLimitStore } from "../domain/ports.js";

/**
 * Port of domain/gcra.ts, executed atomically inside Redis (scripts run
 * single-threaded; no other command interleaves). One round trip, one key,
 * one integer value.
 *
 * `now` comes from Redis TIME, not the gateway: with N gateways, each with its
 * own clock drift, using the gateway clock would let skewed nodes grant or
 * steal quota. Redis is the single time source. (Requires Redis >= 5, where
 * scripts use effects replication so a non-deterministic TIME call is allowed.)
 *
 * PX = time until the bucket is full again, so idle keys evict themselves at
 * exactly the moment their state becomes meaningless — no cleanup job needed.
 */
const GCRA_LUA = `
local interval = tonumber(ARGV[1])
local window = tonumber(ARGV[2])

local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)

local tat = tonumber(redis.call('GET', KEYS[1])) or now
if tat < now then tat = now end

local new_tat = tat + interval
local allow_at = new_tat - window

if now < allow_at then
  return {0, 0, math.ceil(tat - now), math.ceil(allow_at - now)}
end

local ttl = math.ceil(new_tat - now)
redis.call('SET', KEYS[1], new_tat, 'PX', ttl)
return {1, math.floor((window - (new_tat - now)) / interval), ttl, 0}
`;

type GcraReply = [allowed: number, remaining: number, resetAfterMs: number, retryAfterMs: number];
type RedisWithGcra = Redis & {
  rateLimitGcra(key: string, intervalMs: number, windowMs: number): Promise<GcraReply>;
};

export class RedisRateLimitStore implements RateLimitStore {
  private readonly redis: RedisWithGcra;

  constructor(redis: Redis) {
    // defineCommand uses EVALSHA and transparently falls back to EVAL on
    // NOSCRIPT, so the script body is sent once per connection, not per request.
    redis.defineCommand("rateLimitGcra", { numberOfKeys: 1, lua: GCRA_LUA });
    this.redis = redis as RedisWithGcra;
  }

  async consume(key: string, policy: RateLimitPolicy): Promise<RateLimitDecision> {
    const [allowed, remaining, resetAfterMs, retryAfterMs] = await this.redis.rateLimitGcra(
      key,
      emissionIntervalMs(policy),
      policy.windowMs
    );
    return { allowed: allowed === 1, limit: policy.limit, remaining, resetAfterMs, retryAfterMs };
  }
}
