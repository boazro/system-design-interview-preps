import express, { type Express, type Request, type Response } from "express";
import type { UrlCache, UrlRepository } from "../domain/ports.js";
import { InvalidUrlError, resolveShortCode, shortenUrl } from "../domain/shortenUrl.js";

export function createApp(repository: UrlRepository, cache: UrlCache): Express {
  const app = express();
  app.use(express.json());

  app.post("/api/shorten", async (req: Request, res: Response) => {
    const { url } = req.body as { url?: unknown };

    if (typeof url !== "string" || url.length === 0) {
      res.status(400).json({ error: "Request body must include a non-empty 'url' string" });
      return;
    }

    try {
      const shortCode = await shortenUrl(url, repository, cache);
      res.status(201).json({ shortCode, shortUrl: `/${shortCode}` });
    } catch (err) {
      if (err instanceof InvalidUrlError) {
        res.status(400).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.get("/:shortCode", async (req: Request, res: Response) => {
    const { shortCode } = req.params;
    if (!shortCode) {
      res.status(400).json({ error: "Missing short code" });
      return;
    }

    const longUrl = await resolveShortCode(shortCode, repository, cache);
    if (longUrl === null) {
      res.status(404).json({ error: "Short code not found" });
      return;
    }

    // 302, not 301: redirects must be revalidated on every request so we
    // can count clicks and repoint/expire links. See README "Design Choices".
    res.redirect(302, longUrl);
  });

  return app;
}
