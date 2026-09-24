# System Design Interview Prep

Practical, runnable implementations of scalable system design interview questions. Each question lives in its own self-contained folder with its own `package.json`, source, tests, and a design-decisions README.

## Stack

- Node.js + TypeScript (strict mode)
- Vitest for unit/integration tests
- Clean architecture: API layer / business logic / cache & data layer, dependencies pointing inward

See [CLAUDE.md](CLAUDE.md) for the full engineering guidelines these implementations follow.

## Structure

```
/
├── README.md              # this file
├── CLAUDE.md               # engineering guidelines
├── url-shortener/          # one question
├── rate-limiter/           # distributed API rate limiter (GCRA on Redis)
│   ├── README.md           # requirements, design decisions, trade-offs
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── api/             # HTTP layer (routes, controllers)
│   │   ├── domain/          # business logic, pure functions
│   │   └── infra/           # cache, database, external clients
│   └── tests/               # vitest specs + load-test scripts
└── <next-question>/
```

## Adding a new question

1. Create a new top-level folder named after the question, kebab-case (e.g. `rate-limiter`, `news-feed`).
2. `npm init` a standalone TypeScript project inside it — each question is independently installable and runnable; do not share a root `package.json` across questions.
3. Add a `README.md` in that folder covering:
   - Functional requirements
   - Non-functional requirements (scale, latency, availability targets)
   - Key design decisions and the trade-offs behind them
   - Request/data flow (component diagram in words is fine)
4. Structure `src/` along clean-architecture lines: `api/` (transport), `domain/` (business rules, no framework imports), `infra/` (persistence, cache, external services).
5. Add a Vitest suite under `tests/` covering the core logic. Where relevant, add a load-simulation script demonstrating the scaling behavior the design is meant to handle (e.g. cache absorbing read spikes).
