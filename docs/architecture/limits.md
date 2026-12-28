# Limits

Keeps one caller from using up the service, and keeps the service inside its free plan.

**Files:** `apps/web/worker/limits.ts`, `apps/web/worker/gate.ts`

## Per minute

A `Gate` is a Durable Object that counts for one caller. There is one for each address and one for each account, for the whole world, so the count is exact. See [counting exactly](decisions/exact-counting.md).

| Who | Requests a minute |
| --- | --- |
| One address | 60 |
| One address signing up or in | 5 |
| One account | 30 |

An IPv6 home gets billions of addresses, so the first four groups count as one address. The address is the one Cloudflare saw. Headers that a visitor can set are not used.

## Per day

Totals are rows in [storage](storage.md), and one SQL statement checks and adds at once. Two requests at the same moment cannot both take the last place.

| What | A day |
| --- | --- |
| Files read, everyone together | 5,000 |
| Files read, one account | 300 |
| New accounts | 200 |
| Saved cases | 1,000 |

## How it fails

- Over a limit, the answer is status 429 with a sentence that says when to try again.
- Many addresses at once are not stopped by a limit per address. The daily totals and the free plan's own cap stop them, so the worst result is a pause until midnight UTC.
