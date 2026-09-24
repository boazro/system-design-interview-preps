import { DEFAULT_POLICY, type RateLimitPolicy } from "./policy.js";
import type { RateLimitDecision, RateLimitStore } from "./ports.js";

/**
 * Who is being limited. Authenticated callers are limited per account (so an
 * account is not penalised for sharing a NAT/office IP, and cannot dodge the
 * limit by rotating IPs); anonymous callers fall back to their client IP.
 */
export type ClientIdentity =
  | { readonly kind: "account"; readonly accountId: string }
  | { readonly kind: "ip"; readonly ip: string };

const KEY_PREFIX = "rl";

/**
 * Short keys on purpose: the key dominates per-entry memory in Redis, the
 * value is a single integer. Format: `rl:<a|i>:<identity>:<routeId>`.
 */
export function buildRateLimitKey(identity: ClientIdentity, routeId: string): string {
  const scope = identity.kind === "account" ? `a:${identity.accountId}` : `i:${identity.ip}`;
  return `${KEY_PREFIX}:${scope}:${routeId}`;
}

export class RateLimiter {
  constructor(
    private readonly store: RateLimitStore,
    private readonly policies: ReadonlyMap<string, RateLimitPolicy> = new Map(),
    private readonly defaultPolicy: RateLimitPolicy = DEFAULT_POLICY
  ) {}

  policyFor(routeId: string): RateLimitPolicy {
    return this.policies.get(routeId) ?? this.defaultPolicy;
  }

  /** Limits are independent per (identity, API): exhausting one API leaves others untouched. */
  check(identity: ClientIdentity, routeId: string): Promise<RateLimitDecision> {
    return this.store.consume(buildRateLimitKey(identity, routeId), this.policyFor(routeId));
  }
}
