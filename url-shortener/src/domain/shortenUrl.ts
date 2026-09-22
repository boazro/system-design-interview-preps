import { toShortCode } from "./shortCode.js";
import type { UrlCache, UrlRepository } from "./ports.js";

export class InvalidUrlError extends Error {
  constructor(input: string) {
    super(`Not a valid absolute URL: ${input}`);
    this.name = "InvalidUrlError";
  }
}

function assertValidUrl(longUrl: string): void {
  try {
    new URL(longUrl);
  } catch {
    throw new InvalidUrlError(longUrl);
  }
}

export async function shortenUrl(
  longUrl: string,
  repository: UrlRepository,
  cache: UrlCache
): Promise<string> {
  assertValidUrl(longUrl);

  const counterValue = await repository.nextCounterValue();
  const shortCode = toShortCode(counterValue);

  await repository.save(shortCode, longUrl);
  await cache.set(shortCode, longUrl);

  return shortCode;
}

export async function resolveShortCode(
  shortCode: string,
  repository: UrlRepository,
  cache: UrlCache
): Promise<string | null> {
  const cached = await cache.get(shortCode);
  if (cached !== null) return cached;

  const longUrl = await repository.findByShortCode(shortCode);
  if (longUrl !== null) {
    await cache.set(shortCode, longUrl);
  }
  return longUrl;
}
