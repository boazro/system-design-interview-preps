import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/api/app.js";
import { ACCOUNT_ID_HEADER } from "../src/api/rateLimitMiddleware.js";
import { createRouteResolver, GATEWAY_ROUTES, UNMATCHED_ROUTE_ID } from "../src/api/routes.js";
import { RateLimiter } from "../src/domain/rateLimiter.js";
import { InMemoryRateLimitStore } from "../src/infra/InMemoryRateLimitStore.js";

describe("route resolver", () => {
  const resolve = createRouteResolver(GATEWAY_ROUTES);

  it("maps concrete paths onto one per-API route id", () => {
    expect(resolve("GET", "/api/items")).toBe("items.list");
    expect(resolve("GET", "/api/items/1")).toBe("items.get");
    expect(resolve("GET", "/api/items/2/")).toBe("items.get");
    expect(resolve("post", "/api/orders")).toBe("orders.create");
  });

  it("buckets unknown method/path combinations together", () => {
    expect(resolve("DELETE", "/api/orders")).toBe(UNMATCHED_ROUTE_ID);
    expect(resolve("GET", "/api/items/1/extra")).toBe(UNMATCHED_ROUTE_ID);
  });
});

describe("gateway rate limiting", () => {
  let server: Server;
  let baseUrl: string;
  let now: number;

  beforeEach(async () => {
    now = 1_700_000_000_000;
    const app = createApp(new RateLimiter(new InMemoryRateLimitStore(() => now)));
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("Failed to bind server");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(() => {
    server.close();
  });

  const get = (path: string, accountId?: string) =>
    fetch(`${baseUrl}${path}`, { headers: accountId ? { [ACCOUNT_ID_HEADER]: accountId } : {} });

  async function burn(n: number, path: string, accountId?: string): Promise<Response[]> {
    const responses: Response[] = [];
    for (let i = 0; i < n; i++) responses.push(await get(path, accountId));
    return responses;
  }

  it("sends RateLimit headers on successful responses so clients can self-pace", async () => {
    const res = await get("/api/items", "alice");
    expect(res.status).toBe(200);
    expect(res.headers.get("ratelimit-policy")).toBe("100;w=60");
    expect(res.headers.get("ratelimit-limit")).toBe("100");
    expect(res.headers.get("ratelimit-remaining")).toBe("99");
    expect(res.headers.get("ratelimit-reset")).toBe("1");
    expect(res.headers.get("retry-after")).toBeNull();
  });

  it("returns 429 with Retry-After after 100 calls/minute to one API", async () => {
    const ok = await burn(100, "/api/items", "alice");
    expect(ok.every((r) => r.status === 200)).toBe(true);

    const limited = await get("/api/items", "alice");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("ratelimit-remaining")).toBe("0");
    expect(limited.headers.get("retry-after")).toBe("1");
    expect(await limited.json()).toEqual({ error: "Too Many Requests", retryAfterSeconds: 1 });

    // A client honouring Retry-After gets through.
    now += 1_000;
    expect((await get("/api/items", "alice")).status).toBe(200);
  });

  it("limits each API independently", async () => {
    await burn(100, "/api/items", "alice");
    expect((await get("/api/items", "alice")).status).toBe(429);
    expect((await get("/api/items/7", "alice")).status).toBe(200);
  });

  it("limits by account when present, otherwise by IP", async () => {
    await burn(100, "/api/items"); // anonymous: keyed by 127.0.0.1
    expect((await get("/api/items")).status).toBe(429);
    // Same IP, but authenticated: own bucket, unaffected by the anonymous traffic.
    expect((await get("/api/items", "alice")).status).toBe(200);
  });

  it("rejects before the request body is parsed or handled", async () => {
    for (let i = 0; i < 100; i++) {
      await fetch(`${baseUrl}/api/orders`, { method: "POST", headers: { [ACCOUNT_ID_HEADER]: "alice" } });
    }
    const res = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: { [ACCOUNT_ID_HEADER]: "alice", "Content-Type": "application/json" },
      body: "{ not json",
    });
    expect(res.status).toBe(429); // a 400 would mean the JSON parser ran first
  });

  it("never rate-limits health checks", async () => {
    await burn(150, "/healthz");
    const res = await get("/healthz");
    expect(res.status).toBe(200);
    expect(res.headers.get("ratelimit-limit")).toBeNull();
  });
});
