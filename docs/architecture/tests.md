# Tests

**Files:** `packages/engine/test/sqlite.test.ts`, `packages/engine/test/redis.test.ts`, `packages/engine/test/hostile.test.ts`, `packages/afterwrite/test/log.test.ts`, `apps/web/test/api.test.ts`, `apps/web/test/browser/site.spec.ts`, `apps/web/scripts/proof.ts`

| What is tested | How |
| --- | --- |
| The [formats](formats.md) | Small logs are cut at every byte and changed at every byte. Each answer is compared with SQLite or `redis-check-aof`. |
| The [log library](log-library.md) | A program that writes is killed, and every record it confirmed must still be there. |
| The [API](api.md) | Requests to the real Worker and database, running locally: other people's cases, wrong keys, other sites, and each limit. |
| The [website](website.md) | A real browser at desktop and phone size, with accessibility checks. |

`npm run proof -w @afterwrite/web` measures the numbers on the website and writes them to `apps/web/src/proof.json`. On 2026-12-27 it compared 10,099 damaged files with SQLite and Redis and found no difference. It also killed a writer 100 times, and none of the 68,521 confirmed records was lost.

## What they do not show

- What happens in a real power cut.
- Limits on the live site. Local tests passed with a limiter that did not hold online, so limits are also tried on the live site after a change. See [counting exactly](decisions/exact-counting.md).
