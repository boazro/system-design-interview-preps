import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { RateLimitDecision } from "../domain/ports.js";
import type { ClientIdentity, RateLimiter } from "../domain/rateLimiter.js";
import type { RouteResolver } from "./routes.js";

/**
 * Stand-in for real authentication. In production the gateway would verify a
 * JWT/session and derive the account id from the verified claims; trusting a
 * raw client header would let anyone spend (or exhaust) another account's quota.
 */
export const ACCOUNT_ID_HEADER = "x-account-id";

export function resolveIdentity(req: Request): ClientIdentity {
  const accountId = req.get(ACCOUNT_ID_HEADER);
  if (accountId) return { kind: "account", accountId };
  // req.ip honours the app's `trust proxy` setting — configure it to the exact
  // number of proxy hops, or X-Forwarded-For becomes a limit-bypass vector.
  return { kind: "ip", ip: req.ip ?? req.socket.remoteAddress ?? "unknown" };
}

/**
 * Emits the IETF draft RateLimit header fields on EVERY response, not only on
 * 429s, so well-behaved clients can pace themselves proactively and never hit
 * the limit (requirement #4). Retry-After (RFC 9110) is added on rejection.
 */
export function setRateLimitHeaders(res: Response, decision: RateLimitDecision, windowMs: number): void {
  res.setHeader("RateLimit-Policy", `${decision.limit};w=${Math.ceil(windowMs / 1000)}`);
  res.setHeader("RateLimit-Limit", decision.limit);
  res.setHeader("RateLimit-Remaining", decision.remaining);
  res.setHeader("RateLimit-Reset", Math.ceil(decision.resetAfterMs / 1000));
  if (!decision.allowed) {
    res.setHeader("Retry-After", Math.max(1, Math.ceil(decision.retryAfterMs / 1000)));
  }
}

export function createRateLimitMiddleware(limiter: RateLimiter, resolveRoute: RouteResolver): RequestHandler {
  return async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    const routeId = resolveRoute(req.method, req.path);
    let decision: RateLimitDecision;
    try {
      decision = await limiter.check(resolveIdentity(req), routeId);
    } catch (err) {
      // Last line of defence (the store already degrades on its own): a bug in
      // the limiter must not take the API down with it. Fail open.
      console.error("rate limiter error, failing open:", err);
      next();
      return;
    }

    setRateLimitHeaders(res, decision, limiter.policyFor(routeId).windowMs);

    if (!decision.allowed) {
      res.status(429).json({
        error: "Too Many Requests",
        retryAfterSeconds: Math.max(1, Math.ceil(decision.retryAfterMs / 1000)),
      });
      return;
    }
    next();
  };
}
