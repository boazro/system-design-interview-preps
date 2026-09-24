import express, { type Express } from "express";
import type { RateLimiter } from "../domain/rateLimiter.js";
import { createRateLimitMiddleware } from "./rateLimitMiddleware.js";
import { createRouteResolver, GATEWAY_ROUTES } from "./routes.js";

export interface AppOptions {
  /** Express `trust proxy` value — number of trusted proxy hops in front of the gateway. */
  readonly trustProxy?: number | boolean;
}

/**
 * The gateway. Order of middleware is the point of this file:
 *   1. health check  — load balancer probes must never be throttled
 *   2. rate limiter  — before body parsing, auth, or any handler work, so a
 *                      rejected request costs one Redis round trip and nothing else
 *   3. body parsing + handlers
 *
 * The handlers are deliberately trivial placeholders: this project only
 * demonstrates the limiter component.
 */
export function createApp(limiter: RateLimiter, options: AppOptions = {}): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", options.trustProxy ?? false);

  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use(createRateLimitMiddleware(limiter, createRouteResolver(GATEWAY_ROUTES)));

  app.use(express.json());

  app.get("/api/items", (_req, res) => {
    res.json({ items: [] });
  });
  app.get("/api/items/:id", (req, res) => {
    res.json({ id: req.params.id });
  });
  app.post("/api/orders", (_req, res) => {
    res.status(201).json({ status: "created" });
  });

  return app;
}
