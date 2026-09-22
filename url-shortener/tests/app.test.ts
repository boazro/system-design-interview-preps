import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/api/app.js";
import { InMemoryUrlCache } from "../src/infra/InMemoryUrlCache.js";
import { InMemoryUrlRepository } from "../src/infra/InMemoryUrlRepository.js";

describe("url-shortener API", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApp(new InMemoryUrlRepository(), new InMemoryUrlCache());
    await new Promise<void>((resolve) => {
      server = app.listen(0, resolve);
    });
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("Failed to bind server");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(() => {
    server.close();
  });

  it("shortens a URL then redirects through it", async () => {
    const shortenRes = await fetch(`${baseUrl}/api/shorten`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/some/long/path" }),
    });
    expect(shortenRes.status).toBe(201);
    const { shortCode } = (await shortenRes.json()) as { shortCode: string };
    expect(shortCode).toHaveLength(7);

    const redirectRes = await fetch(`${baseUrl}/${shortCode}`, { redirect: "manual" });
    expect(redirectRes.status).toBe(302);
    expect(redirectRes.headers.get("location")).toBe("https://example.com/some/long/path");
  });

  it("returns 400 for a missing url field", async () => {
    const res = await fetch(`${baseUrl}/api/shorten`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it("returns 404 for an unknown short code", async () => {
    const res = await fetch(`${baseUrl}/does-not-exist`, { redirect: "manual" });
    expect(res.status).toBe(404);
  });
});
