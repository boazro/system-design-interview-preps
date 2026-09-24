import type { RateLimitPolicy } from "../domain/policy.js";
import type { Clock, RateLimitDecision, RateLimitStore } from "../domain/ports.js";

export interface FailoverOptions {
  /** Upper bound on latency the limiter may add to a request. */
  readonly timeoutMs: number;
  /** After a primary failure, skip the primary entirely for this long (circuit open). */
  readonly cooldownMs: number;
  readonly clock?: Clock;
  readonly onPrimaryFailure?: (err: unknown) => void;
}

class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Rate limit store did not respond within ${ms}ms`);
    this.name = "TimeoutError";
  }
}

/**
 * Circuit breaker around the shared (Redis) store with a process-local fallback.
 *
 * The rate limiter protects the system; it must never become the reason the
 * system is down. So on primary failure we neither fail closed (reject all
 * traffic — self-inflicted outage) nor fully fail open (no protection at all),
 * but degrade to per-gateway limiting. With G gateways the effective global
 * limit temporarily becomes up to G x limit, which is an acceptable, bounded
 * over-admission for the duration of the outage.
 *
 * The open circuit matters as much as the timeout: without it, every request
 * during an outage would still pay `timeoutMs` before falling back.
 */
export class FailoverRateLimitStore implements RateLimitStore {
  private circuitOpenUntil = 0;
  private readonly clock: Clock;

  constructor(
    private readonly primary: RateLimitStore,
    private readonly fallback: RateLimitStore,
    private readonly options: FailoverOptions
  ) {
    this.clock = options.clock ?? Date.now;
  }

  get isDegraded(): boolean {
    return this.clock() < this.circuitOpenUntil;
  }

  async consume(key: string, policy: RateLimitPolicy): Promise<RateLimitDecision> {
    if (this.isDegraded) return this.fallback.consume(key, policy);

    try {
      return await withTimeout(this.primary.consume(key, policy), this.options.timeoutMs);
    } catch (err) {
      this.circuitOpenUntil = this.clock() + this.options.cooldownMs;
      this.options.onPrimaryFailure?.(err);
      return this.fallback.consume(key, policy);
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
