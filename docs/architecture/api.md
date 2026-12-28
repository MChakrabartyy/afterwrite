# API

A Cloudflare Worker that answers `/api/v1/*` and `/mcp`. It decides who may do what, and does no heavy work itself.

**Files:** `apps/web/worker/index.ts`, `apps/web/worker/respond.ts`, `apps/web/worker/cases.ts`, `apps/web/wrangler.jsonc`

Every request goes through the same steps:

1. The [limits](limits.md) count it by address, before anything else. Wrong keys and unknown paths count too.
2. [Accounts](accounts.md) finds out who is calling.
3. Saved cases, keys and sessions are read from or written to [storage](storage.md).
4. A request to read a file goes to the [reader](reader.md), and only after the key and the limits have been checked.

Pages are plain files. Cloudflare serves them without starting the Worker, so visits to the website don't use its daily allowance.

## Saved cases

A case is a report with a note. Its shape is fixed in `apps/web/worker/cases.ts`, and anything else in the request is dropped. Quotes from the file are among what is dropped, so a case never holds the file's content.

## How it fails

- A problem the caller can fix is a `Refusal`: a status, a short code and a sentence that says what to do.
- Cloudflare's free plan allows 100,000 Worker requests a day for the whole Cloudflare account. When they are used up, the API stops until midnight UTC. Nothing is billed.
