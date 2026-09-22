/**
 * "Celebrity spike" simulation: fires 200 concurrent requests at a single
 * short link and shows that the cache — not the database — absorbs the
 * load. Uses the in-memory repository/cache so it needs no external infra;
 * the InMemoryUrlRepository's findByShortCode calls stand in for what would
 * be real database queries, and their count is the number that matters.
 *
 * Run with: npm run loadtest
 */
import autocannon from "autocannon";
import { createApp } from "../../src/api/app.js";
import { InMemoryUrlCache } from "../../src/infra/InMemoryUrlCache.js";
import { InMemoryUrlRepository } from "../../src/infra/InMemoryUrlRepository.js";
import { shortenUrl } from "../../src/domain/shortenUrl.js";

const CONCURRENT_CONNECTIONS = 200;
const DURATION_SECONDS = 5;

async function main() {
  const repository = new InMemoryUrlRepository();
  const cache = new InMemoryUrlCache();

  let dbReadCount = 0;
  const originalFindByShortCode = repository.findByShortCode.bind(repository);
  repository.findByShortCode = async (shortCode: string) => {
    dbReadCount++;
    return originalFindByShortCode(shortCode);
  };

  const shortCode = await shortenUrl("https://example.com/celebrity-link", repository, cache);
  console.log(`Seeded short link: /${shortCode} -> https://example.com/celebrity-link`);

  const app = createApp(repository, cache);
  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Failed to bind server");
  const url = `http://127.0.0.1:${address.port}/${shortCode}`;

  console.log(
    `\nFiring ${CONCURRENT_CONNECTIONS} concurrent connections at ${url} for ${DURATION_SECONDS}s...\n`
  );

  const result = await autocannon({
    url,
    connections: CONCURRENT_CONNECTIONS,
    duration: DURATION_SECONDS,
  });

  server.close();

  console.log(autocannon.printResult(result));
  console.log(
    "Note: autocannon buckets by 2xx, so the redirect's 302 status shows up as " +
      "'non 2xx' above — that's expected, not a failure."
  );
  console.log(`Total HTTP requests completed: ${result.requests.sent}`);
  console.log(`Database reads that occurred: ${dbReadCount}`);
  console.log(
    dbReadCount <= 1
      ? "✅ Cache absorbed the spike: the database was read at most once (the initial cache miss)."
      : `⚠️  Expected at most 1 database read, saw ${dbReadCount}.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
