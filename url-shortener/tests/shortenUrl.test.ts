import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryUrlCache } from "../src/infra/InMemoryUrlCache.js";
import { InMemoryUrlRepository } from "../src/infra/InMemoryUrlRepository.js";
import { InvalidUrlError, resolveShortCode, shortenUrl } from "../src/domain/shortenUrl.js";

describe("shortenUrl / resolveShortCode", () => {
  let repository: InMemoryUrlRepository;
  let cache: InMemoryUrlCache;

  beforeEach(() => {
    repository = new InMemoryUrlRepository();
    cache = new InMemoryUrlCache();
  });

  it("rejects malformed URLs", async () => {
    await expect(shortenUrl("not-a-url", repository, cache)).rejects.toThrow(InvalidUrlError);
  });

  it("shortens a URL and resolves it back via the cache", async () => {
    const shortCode = await shortenUrl("https://example.com/very/long/path", repository, cache);

    expect(await cache.get(shortCode)).toBe("https://example.com/very/long/path");
    expect(await resolveShortCode(shortCode, repository, cache)).toBe(
      "https://example.com/very/long/path"
    );
  });

  it("falls back to the repository on a cache miss and repopulates the cache", async () => {
    const shortCode = await shortenUrl("https://example.com/x", repository, cache);

    // simulate an evicted/cold cache
    cache = new InMemoryUrlCache();
    expect(await cache.get(shortCode)).toBeNull();

    const resolved = await resolveShortCode(shortCode, repository, cache);
    expect(resolved).toBe("https://example.com/x");
    expect(await cache.get(shortCode)).toBe("https://example.com/x");
  });

  it("returns null for an unknown short code", async () => {
    expect(await resolveShortCode("zzzzzzz", repository, cache)).toBeNull();
  });

  it("generates distinct short codes for successive URLs", async () => {
    const a = await shortenUrl("https://example.com/a", repository, cache);
    const b = await shortenUrl("https://example.com/b", repository, cache);
    expect(a).not.toBe(b);
  });
});
