import express, { type Express } from "express";
import type { UrlCache, UrlRepository } from "../domain/ports.js";
import { createRedirectHandler, createShortenHandler } from "./middleware.js";

export function createApp(repository: UrlRepository, cache: UrlCache): Express {
  const app = express();

  // Parses JSON request bodies (Content-Type: application/json) into req.body.
  app.use(express.json());

  app.post("/api/shorten", createShortenHandler(repository, cache));
  app.get("/:shortCode", createRedirectHandler(repository, cache));

  return app;
}
