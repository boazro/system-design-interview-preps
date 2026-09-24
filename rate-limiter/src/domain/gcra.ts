import { emissionIntervalMs, type RateLimitPolicy } from "./policy.js";
import type { RateLimitDecision } from "./ports.js";

export interface GcraResult {
  readonly decision: RateLimitDecision;
  /** New TAT to persist, or null when the request was rejected (state unchanged). */
  readonly newTat: number | null;
}

/**
 * Generic Cell Rate Algorithm — a token bucket that stores a single number.
 *
 * Instead of `{ tokens, lastRefill }`, GCRA stores the Theoretical Arrival Time
 * (TAT): the instant at which the bucket would be completely full again. The
 * remaining tokens are derived on read: `(windowMs - (tat - now)) / T`.
 *
 * - Burst of `limit` requests is allowed (good users never notice the limiter).
 * - Refill is continuous at 1 request per T = windowMs / limit, so there is no
 *   fixed-window boundary where 2x the limit can slip through.
 * - Rejected requests do NOT advance the TAT, so a client that honours
 *   Retry-After is guaranteed to succeed on its retry.
 *
 * This function is the reference implementation. The Redis Lua script in
 * infra/RedisRateLimitStore.ts is a line-for-line port and must stay in sync.
 */
export function evaluateGcra(
  storedTat: number | null,
  nowMs: number,
  policy: RateLimitPolicy
): GcraResult {
  const interval = emissionIntervalMs(policy);
  const tat = Math.max(storedTat ?? nowMs, nowMs);
  const newTat = tat + interval;
  const allowAt = newTat - policy.windowMs;

  if (nowMs < allowAt) {
    return {
      decision: {
        allowed: false,
        limit: policy.limit,
        remaining: 0,
        resetAfterMs: Math.ceil(tat - nowMs),
        retryAfterMs: Math.ceil(allowAt - nowMs),
      },
      newTat: null,
    };
  }

  return {
    decision: {
      allowed: true,
      limit: policy.limit,
      remaining: Math.floor((policy.windowMs - (newTat - nowMs)) / interval),
      resetAfterMs: Math.ceil(newTat - nowMs),
      retryAfterMs: 0,
    },
    newTat,
  };
}
