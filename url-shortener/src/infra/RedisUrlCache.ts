import type { Redis } from "ioredis";
import type { UrlCache } from "../domain/ports.js";

const KEY_PREFIX = "shorturl:";
const DEFAULT_TTL_SECONDS = 24 * 60 * 60;

export class RedisUrlCache implements UrlCache {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds: number = DEFAULT_TTL_SECONDS
  ) {}

  async get(shortCode: string): Promise<string | null> {
    return this.redis.get(KEY_PREFIX + shortCode);
  }

  async set(shortCode: string, longUrl: string): Promise<void> {
    await this.redis.set(KEY_PREFIX + shortCode, longUrl, "EX", this.ttlSeconds);
  }
}
