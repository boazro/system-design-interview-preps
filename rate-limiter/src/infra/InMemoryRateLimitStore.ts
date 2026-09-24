import { evaluateGcra } from "../domain/gcra.js";
import type { RateLimitPolicy } from "../domain/policy.js";
import type { Clock, RateLimitDecision, RateLimitStore } from "../domain/ports.js";

const SWEEP_EVERY_N_OPS = 10_000;

/**
 * Process-local store. Atomic by construction: `consume` has no `await`
 * between read and write, so the event loop cannot interleave two calls.
 *
 * Used in tests and as the degraded-mode fallback behind
 * FailoverRateLimitStore when Redis is unavailable. It is NOT shared across
 * gateway instances — see README "Bottleneck: Redis is down".
 */
export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly tats = new Map<string, number>();
  private opsSinceSweep = 0;

  constructor(private readonly clock: Clock = Date.now) {}

  async consume(key: string, policy: RateLimitPolicy): Promise<RateLimitDecision> {
    const now = this.clock();
    const { decision, newTat } = evaluateGcra(this.tats.get(key) ?? null, now, policy);
    if (newTat !== null) this.tats.set(key, newTat);

    if (++this.opsSinceSweep >= SWEEP_EVERY_N_OPS) this.sweep(now);
    return decision;
  }

  get size(): number {
    return this.tats.size;
  }

  /** A TAT in the past means "bucket full" — identical to having no entry. Mirrors Redis PX expiry. */
  sweep(now: number = this.clock()): void {
    this.opsSinceSweep = 0;
    for (const [key, tat] of this.tats) {
      if (tat <= now) this.tats.delete(key);
    }
  }
}
