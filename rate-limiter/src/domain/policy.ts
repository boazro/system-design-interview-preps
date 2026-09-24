/**
 * "`limit` requests per `windowMs`", enforced as a GCRA / token bucket:
 * a client may burst up to `limit` requests at once, and capacity refills
 * continuously at one request per `emissionIntervalMs`.
 */
export interface RateLimitPolicy {
  readonly limit: number;
  readonly windowMs: number;
}

export function createPolicy(limit: number, windowMs: number): RateLimitPolicy {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(`limit must be a positive integer, got ${limit}`);
  }
  if (!Number.isInteger(windowMs) || windowMs < 1) {
    throw new RangeError(`windowMs must be a positive integer, got ${windowMs}`);
  }
  return Object.freeze({ limit, windowMs });
}

/** Time it takes for one unit of quota to refill (T in GCRA literature). */
export function emissionIntervalMs(policy: RateLimitPolicy): number {
  return policy.windowMs / policy.limit;
}

/** Requirement #2: every API gets 100 calls per minute per identity. */
export const DEFAULT_POLICY: RateLimitPolicy = createPolicy(100, 60_000);
