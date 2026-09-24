# Rate Limiter

Design the rate limiting component of an API gateway. The APIs behind it are placeholders and authentication is simulated — the limiter is the only real component here.

## Functional Requirements

1. Limit per **account** for authenticated callers; per **client IP** for anonymous callers.
2. Each API gets **100 calls / minute** per identity, independently (exhausting `GET /api/items` leaves `POST /api/orders` untouched).
3. Rejected calls get **`429 Too Many Requests`** with `Retry-After` and `RateLimit-*` headers so clients can back off politely.
4. Well-behaved users should never notice the limiter.
5. Enforced at the **API gateway**, as early in the request pipeline as possible.

## Non-Functional Requirements

- **Low latency**: one Redis round trip (sub-ms in-DC) per request; the limiter may add at most `timeoutMs` (50ms) even when Redis is sick.
- **Correct under concurrency**: exact limits across N gateway instances — no check-then-set races.
- **Minimal storage**: O(1) per (identity, API), and idle state must disappear on its own.
- **Availability over strictness**: the limiter protects the system; it must never be the reason the system is down.

## Capacity Estimate

| | Today | 1000x growth |
|---|---|---|
| Active users | 10K | 10M |
| Calls/day | 10K x 100 = **1M** | 1B |
| Average rate | 1M / 86,400 ≈ **12 rps** | 12K rps |
| Peak hour (3x) | **≈ 35 rps** | ≈ 35K rps |
| Redis ops | 1 `EVALSHA` per request | same |

**Storage.** GCRA keeps one integer per `(identity, API)` key, with a TTL equal to "time until the bucket is full again" (≤ 60s). So the number of live keys is bounded by *requests in the last minute*, not by user count:

- Live keys ≤ peak rps x 60s → today ≈ 35 x 60 ≈ **2.1K keys**; at 1000x ≈ **2.1M keys**.
- ~150 B/key in Redis (key string ≈ 40–60 B + dict/expire overhead + integer value) → today **≈ 300 KB**, at 1000x **≈ 300 MB**.
- Absolute worst case today (every one of 10K users hitting all 3 APIs within the same minute): 30K keys ≈ 4.5 MB.

A single Redis primary does 100K+ simple Lua ops/s, so today's load is ~0.03% of one node. The design problem is not today's load — it's making sure nothing needs re-architecting to get to 1000x (see [Scaling](#bottleneck-scaling-to-a-much-larger-load)).

## Algorithm Choice: GCRA (token bucket, single-value form)

| Algorithm | State per key | Accuracy | Notes |
|---|---|---|---|
| Fixed window counter | 1 int | ❌ admits **2x** at window boundaries (100 at 0:59.9 + 100 at 1:00.0) | cheapest, but wrong |
| Sliding window **log** | up to `limit` timestamps (ZSET: ~100 x ~60 B ≈ **6 KB**) | exact | memory scales with the limit; O(log n) ZSET ops |
| Sliding window counter | 2 ints | approximate (assumes uniform distribution in previous window) | good, but approximate |
| Token bucket | 2 fields: `tokens` + `lastRefill` (a HASH) | exact, allows bursts | the "counter + since timestamp" option |
| **GCRA** | **1 int: `TAT`** | exact, allows bursts, smooth refill | **chosen** |

GCRA is mathematically a token bucket, but instead of storing `{ tokens, lastRefill }` it stores the **Theoretical Arrival Time** (TAT) — the instant the bucket would be completely full again. Everything else is derived from `TAT - now`:

```
T        = window / limit              (600 ms for 100/min)
tat      = max(stored_tat ?? now, now)
new_tat  = tat + T
allow_at = new_tat - window
if now < allow_at  → reject; Retry-After = allow_at - now   (state NOT written)
else               → allow;  remaining   = (window - (new_tat - now)) / T
                             SET key new_tat PX (new_tat - now)
```

Why this is the best fit for the requirements:

- **Storage**: one integer per key (vs ~6 KB for a sliding log), smaller than a token-bucket HASH. `PX = new_tat - now` means a key expires exactly when its state becomes equivalent to "no key" — no cleanup job, and idle users cost zero bytes.
- **Time**: O(1), one `GET` + one `SET` inside one script, one network round trip.
- **Good users don't notice** (req. #4): a full burst of 100 is allowed immediately, and capacity refills continuously (1 every 600ms) rather than all-at-once at a window boundary. A user doing a normal 100 calls/day never gets close.
- **Abuse**: no boundary burst exploit (unlike fixed windows). Rejected requests **don't** advance the TAT, so hammering while limited doesn't extend the penalty, and a client that honours `Retry-After` is guaranteed to succeed on retry.

## Atomicity & Distributed State

The state lives in **Redis**, outside the gateways, so any number of stateless gateway instances share one view of each client's quota.

The whole read-compute-write runs as **one Lua script** ([RedisRateLimitStore.ts](src/infra/RedisRateLimitStore.ts)). Redis executes scripts single-threaded, so there is no window where two gateways both read `remaining = 1` and both admit. The Redis integration test fires 400 requests from 4 separate connections at one key and asserts exactly 100 are admitted.

Two further details that matter at scale:

- **Clock source is Redis `TIME`**, not the gateway's clock. With N gateways, clock skew between them would otherwise let a skewed node over- or under-admit.
- **`EVALSHA`** via ioredis `defineCommand`: the script body is sent once per connection, then only its SHA.

The pure TypeScript implementation ([gcra.ts](src/domain/gcra.ts)) is the reference; the Lua script is a line-for-line port. The in-memory store uses the TS version and is atomic because there is no `await` between its read and write.

## Response Headers

Sent on **every** limited response, not only 429s, so clients can pace themselves before ever being rejected (IETF `draft-ietf-httpapi-ratelimit-headers` field names):

```
RateLimit-Policy: 100;w=60        # 100 requests per 60s window
RateLimit-Limit: 100
RateLimit-Remaining: 37
RateLimit-Reset: 38               # seconds until the full quota is restored
Retry-After: 1                    # 429 only (RFC 9110): seconds until the next request will succeed
```

429 body: `{ "error": "Too Many Requests", "retryAfterSeconds": 1 }`.

## Placement in the Gateway

```
Client ─► LB ─► Gateway (stateless, N instances)
                  │
                  ├─ /healthz ─────────────────────► 200   (LB probes are never limited)
                  │
                  ├─ resolve routeId (GET /api/items/42 → "items.get")
                  ├─ resolve identity (account id, else client IP)
                  ├─ EVALSHA gcra rl:a:alice:items.get ──► Redis  (1 RTT, atomic)
                  │      ├─ rejected ─► 429 + headers      (no body parsing, no handler work)
                  │      └─ allowed  ─► set headers ─► body parser ─► handler
```

The limiter runs **before body parsing**, so a rejected request costs one Redis round trip and nothing else — there's a test asserting a malformed JSON body gets 429, not 400.

**Route resolution** happens at the gateway, before Express routing, via a small route table ([routes.ts](src/api/routes.ts)). Buckets are per *API* (`/api/items/:id`), never per concrete URL — otherwise path params would let a client mint unlimited fresh buckets. Unknown paths share one `unmatched` bucket, so 404-scanning is throttled too.

**Identity** ([rateLimitMiddleware.ts](src/api/rateLimitMiddleware.ts)):
- Account id comes from an `X-Account-Id` header here, as a stand-in for real auth. In production it must come from a *verified* token — otherwise anyone can spend or exhaust another account's quota.
- Client IP uses Express `req.ip`, which honours `trust proxy`. Set `TRUST_PROXY_HOPS` to the exact number of proxies in front of the gateway; trusting `X-Forwarded-For` blindly lets clients spoof a fresh IP per request.

## Bottleneck: Redis is down

The limiter is wrapped in [FailoverRateLimitStore](src/infra/FailoverRateLimitStore.ts), a circuit breaker with a local fallback:

| Option | Behaviour on Redis outage | Verdict |
|---|---|---|
| Fail closed | reject everything | self-inflicted full outage — ❌ |
| Fail open | admit everything | zero protection exactly when the system may be under stress — ❌ |
| **Degrade to local limiting** | each gateway enforces the policy in-process | ✅ bounded over-admission: with G gateways, effective limit ≤ G x 100/min |

Mechanics:
- **Timeout (50ms)** caps the latency the limiter can add when Redis is slow rather than dead.
- **Circuit breaker (5s cooldown)**: after one failure, skip Redis entirely for 5s, then probe again. Without this, every request during an outage would still pay the full timeout.
- Redis client uses `enableOfflineQueue: false` — while disconnected, commands fail immediately instead of queueing up behind a reconnect.
- The middleware has a final **fail-open** `catch` so a bug in the limiter itself can't take down the APIs.

Also worth stating in an interview:
- Rate-limit state is **ephemeral**; Redis runs with persistence off and a replica + Sentinel (or Cluster) for automatic failover. Async replication can lose a few ms of increments on failover → brief, small over-admission. Acceptable; limits are a protection mechanism, not a billing ledger.
- **Gateways** are stateless behind a load balancer; losing one loses nothing.

## Bottleneck: Scaling to a much larger load

What's built in from day 1 so 1000x (≈35K rps peak) needs configuration, not redesign:

- **Stateless gateways** → scale horizontally behind the LB.
- **Every Redis operation touches exactly one key** → the store is **Redis Cluster**-ready as-is. Keys hash-slot across shards by `(identity, API)`; no cross-slot scripts, no multi-key transactions. Add shards to add throughput and memory linearly.
- **Storage is bounded by traffic, not users** (TTL-evicted single-int keys) → ~300 MB at 1000x.
- **Policies are per route** (`RateLimiter` takes a `Map<routeId, policy>`) → tiers or per-endpoint limits are config, not code.
- **One RTT per request**, script cached via `EVALSHA`.

Further steps once the numbers demand it:
- **Local deny cache**: once Redis says "rejected, retry after 600ms", the gateway can reject that key locally for 600ms without asking Redis. This absorbs abusive hot keys (one client hammering one shard) at the gateway for free, with zero accuracy loss.
- **Multi-region**: Redis per region with the quota split across regions (or per-region limits), rather than a cross-region round trip on every request.
- **Edge / CDN / WAF** layer for volumetric L3/L4 or anonymous floods, so they never reach the gateway at all — application-level rate limiting is not DDoS protection.

## Project Layout

- **`src/api`** — gateway: route table, identity resolution, rate limit middleware, placeholder handlers.
- **`src/domain`** — GCRA algorithm (pure), policy, `RateLimiter` use case, `RateLimitStore` port. No framework or Redis imports.
- **`src/infra`** — `RedisRateLimitStore` (Lua), `InMemoryRateLimitStore`, `FailoverRateLimitStore` (circuit breaker).

## Running

```bash
npm install
npm test                                      # unit + gateway tests; Redis suite skipped
REDIS_URL=redis://localhost:6379 npm test     # also runs the cross-connection atomicity test
REDIS_URL=redis://localhost:6379 npm run dev  # gateway on :3000 (runs in degraded local mode if Redis is absent)
```

```bash
# watch RateLimit-Remaining count down, then 429 on call 101
for i in $(seq 1 101); do curl -s -o /dev/null -w "%{http_code} " -H "X-Account-Id: alice" localhost:3000/api/items; done
```
