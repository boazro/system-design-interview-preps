import type { Request, RequestHandler, Response } from "express";
import type { UrlCache, UrlRepository } from "../domain/ports.js";
import { InvalidUrlError, resolveShortCode, shortenUrl } from "../domain/shortenUrl.js";

/**
 * POST /api/shorten
 * Validates that the request body carries a non-empty `url` string, hands it
 * to the domain layer to generate/persist a short code, and returns it.
 * Responds 400 for a missing/malformed body or an invalid URL, 201 on success.
 */
export function createShortenHandler(repository: UrlRepository, cache: UrlCache): RequestHandler {
  return async function shortenHandler(req: Request, res: Response): Promise<void> {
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
  };
}

/**
 * GET /:shortCode
 * Resolves a short code to its long URL (cache first, database on miss — see
 * resolveShortCode) and issues a redirect. Responds 404 if the code is
 * unknown, 400 if the path param is somehow empty.
 *
 * Uses a 302, not a 301: redirects must be revalidated on every request so we
 * can count clicks and repoint/expire links. See README "Design Choices".
 */
export function createRedirectHandler(repository: UrlRepository, cache: UrlCache): RequestHandler {
  return async function redirectHandler(req: Request, res: Response): Promise<void> {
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

    res.redirect(302, longUrl);
  };
}
