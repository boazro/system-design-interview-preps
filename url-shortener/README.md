# URL Shortener

Design and implement a service like bit.ly: given a long URL, return a short one that redirects to it.

## Functional Requirements

- `POST /api/shorten` — given a long URL, return a 7-character short code.
- `GET /:shortCode` — redirect to the original long URL.

## Non-Functional Requirements

- **High availability** over strong consistency — a short link should basically never fail to resolve, even if that means the write path (creating new codes) is briefly less available during a partition.
- **Low latency reads** — redirects are on the user-facing hot path; target single-digit ms at p99 from cache.
- **Read-heavy** — realistic read:write ratios are 100:1 or higher (link created once, clicked many times), so the design optimizes for read scalability first.

## Design Choices

### Counter + Base62 instead of hashing (MD5/SHA)

A hash-based approach (e.g. take MD5 of the URL, truncate to 7 chars) has two problems:
- **Collisions**: truncating a hash to 7 base62 chars (~3.5 * 10^12 keyspace) still collides at scale, and every collision needs a detect-and-retry cycle against the database, adding write-path latency and complexity.
- **Non-obvious uniqueness guarantee**: hash collisions are probabilistic; a counter is exact.

Instead this implementation uses a **monotonically increasing counter** (in production: a distributed ID generator — e.g. pre-allocated counter ranges per app server, or Snowflake-style IDs — so a single counter service isn't a bottleneck or SPOF) and encodes the counter value in **Base62** (`[0-9a-zA-Z]`). This guarantees uniqueness by construction, no collision detection needed, and 7 base62 characters covers 62^7 ≈ 3.5 trillion codes.

### 302 vs 301 redirect

The `GET /:shortCode` endpoint uses a **302 (Found / temporary redirect)**, not 301 (Moved Permanently):
- A 301 tells browsers "cache this redirect forever" — the client stops hitting the server entirely on subsequent visits, which kills the ability to count clicks, and makes it impossible to ever repoint or expire a link.
- A 302 is revalidated on every request, which costs a bit of latency but is what makes click analytics and link mutability (expiry, A/B redirect targets, deletion) possible. This is the standard trade-off real link shorteners make.

### Cache-first read path

Reads dominate, so the redirect path is a cache lookup first, database fallback second, with a write-through/write-back into cache on miss. This keeps the database off the hot path almost entirely and absorbs "celebrity link" spikes (one short link suddenly going viral, e.g. shared in a popular tweet) without database load scaling with request volume.

## Infrastructure / Request Flow

**Write path** (`POST /api/shorten`):
```
Client -> API -> Counter (next ID) -> Base62 encode -> Database (persist mapping) -> Cache (write-through) -> Client
```

**Read path** (`GET /:shortCode`):
```
Client -> API -> Cache lookup
                    ├─ HIT  -> 302 redirect (fast path, no DB touch)
                    └─ MISS -> Database lookup -> populate cache -> 302 redirect
```

At real scale this would sit behind a CDN/edge layer for geographically distributed caching, with the API layer horizontally scaled behind a load balancer, Redis run as a cluster (sharded by short code) for cache throughput, and the database sharded/replicated with read replicas.

## This implementation

This repo's version is a scaled-down but structurally faithful implementation:
- **`src/api`** — Express routes/controllers only, no business logic.
- **`src/domain`** — pure Base62 encoder and the shortening use case, no framework or infra imports.
- **`src/infra`** — an in-memory repository standing in for the database, and a Redis-backed cache.

See `tests/load/spike.ts` for a load simulation (200 concurrent requests to one short link) demonstrating that the cache — not the database — absorbs the spike.
