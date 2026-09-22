import type { UrlRepository } from "../domain/ports.js";

/**
 * Stands in for a real database (e.g. Postgres/DynamoDB) so this repo can
 * run without external infra. In production the counter would be a
 * dedicated ID-generation service (pre-allocated ranges per app server, or
 * a Snowflake-style generator) rather than an in-process counter, since a
 * single mutable counter on one instance is both a bottleneck and a SPOF.
 */
export class InMemoryUrlRepository implements UrlRepository {
  private readonly store = new Map<string, string>();
  private counter = 0;

  async nextCounterValue(): Promise<number> {
    return this.counter++;
  }

  async save(shortCode: string, longUrl: string): Promise<void> {
    this.store.set(shortCode, longUrl);
  }

  async findByShortCode(shortCode: string): Promise<string | null> {
    return this.store.get(shortCode) ?? null;
  }
}
