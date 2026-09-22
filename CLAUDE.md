# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Status

This repository is currently empty (only `.git` present). The guidance below sets expectations for code added going forward. Update this file with concrete commands, entry points, and architecture notes as soon as the first modules land.

## Audience & Communication Style

- Treat the reader as a senior software architect / full-stack developer.
- Skip introductory explanations, basic tutorials, and boilerplate rationale.
- Bias code and discussion toward performance, distributed-systems patterns, high availability, and scale — not language basics.

## Tech Stack

- **Runtime / language:** Node.js + TypeScript, `strict` mode enabled in `tsconfig.json`.
- **Testing:** Vitest for both unit and integration tests.
- **Environment target:** macOS — any shell scripts, build tooling, or Docker configs should assume and be optimized for macOS hosts.

## Architecture Expectations

Follow clean architecture with strict separation of concerns. When adding modules, place them along these layers and keep dependencies pointing inward:

- **API layer** — HTTP/RPC entry points, request/response shaping, validation. No business rules.
- **Business logic** — pure domain logic and orchestration. No framework, transport, or storage imports.
- **Cache / Data layer** — persistence, caching, external service clients. Exposes interfaces consumed by the business layer.

## Workflow Rules

- Keep dependencies minimal and explicit — justify each new package.
- Prefer standard library / Node built-ins over pulling a dependency for a small utility.
- Follow best industry standards as closely as possible (naming, structure, testing, error handling, observability, API design, concurrency, security). This repo doubles as coding-interview prep — code should read like something you'd defend in a senior-level interview or design review.
