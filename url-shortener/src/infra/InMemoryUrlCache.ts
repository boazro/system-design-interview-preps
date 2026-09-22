import type { UrlCache } from "../domain/ports.js";

/**
 * Same interface as RedisUrlCache, backed by a Map. Used in tests and as a
 * local fallback so the service is runnable without a Redis instance.
 */
export class InMemoryUrlCache implements UrlCache {
  private readonly store = new Map<string, string>();
  public hits = 0;
  public misses = 0;

  async get(shortCode: string): Promise<string | null> {
    const value = this.store.get(shortCode) ?? null;
    if (value === null) this.misses++;
    else this.hits++;
    return value;
  }

  async set(shortCode: string, longUrl: string): Promise<void> {
    this.store.set(shortCode, longUrl);
  }
}
