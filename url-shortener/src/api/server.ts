import { Redis } from "ioredis";
import { createApp } from "./app.js";
import { InMemoryUrlRepository } from "../infra/InMemoryUrlRepository.js";
import { RedisUrlCache } from "../infra/RedisUrlCache.js";

const PORT = Number(process.env.PORT ?? 3000);
const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

const repository = new InMemoryUrlRepository();
const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true });
const cache = new RedisUrlCache(redis);

redis.on("error", (err) => {
  console.error("Redis connection error:", err.message);
});

const app = createApp(repository, cache);

app.listen(PORT, () => {
  console.log(`url-shortener listening on http://localhost:${PORT}`);
});
