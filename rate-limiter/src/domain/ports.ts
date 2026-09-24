import type { RateLimitPolicy } from "./policy.js";

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly limit: number;
  /** Requests that may still be sent right now without being rejected. */
  readonly remaining: number;
  /** Time until the full quota (`limit`) is available again. */
  readonly resetAfterMs: number;
  /** Time until the next request would be allowed; 0 when `allowed`. */
  readonly retryAfterMs: number;
}

/**
 * Check-and-consume one unit of quota for `key`, atomically.
 *
 * The read-modify-write MUST be a single atomic step inside the store (Lua
 * script in Redis, single-threaded event loop in-process). Splitting it into a
 * GET in the caller and a SET afterwards is the classic race: N gateways read
 * the same state concurrently and all admit the request.
 */
export interface RateLimitStore {
  consume(key: string, policy: RateLimitPolicy): Promise<RateLimitDecision>;
}

export type Clock = () => number;
