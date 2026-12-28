# Afterwrite

Open the log a crash left behind, see the exact byte where the last good write ends and why, and save a clean copy.

It reads SQLite write-ahead logs, Redis append-only files, JSON Lines, and its own crash-safe log. The website reads files in the browser and never uploads them. The same engine runs on the command line, in a web API and in an MCP server for AI assistants.

## What it can't do

- Bring back data that never reached the disk.
- Repair a damaged record. It keeps what is whole and leaves out what isn't.
- Read SQLite database files on their own, Redis RDB snapshots, or Postgres and MySQL logs.
- Notice a changed line of JSON that is still valid JSON.

## Try it

Needs Node 22.18 or newer.

```sh
npm install
node packages/afterwrite/src/cli.ts inspect apps/web/public/samples/orders.db-wal
npm run dev   # the website, API and MCP server on this computer
```

The first time, create the local database: `cd apps/web && npx wrangler d1 migrations apply afterwrite --local`.

## How it is put together

| Folder | What is in it |
| --- | --- |
| `packages/engine` | Reads, explains and repairs logs. No dependencies, no input or output. |
| `packages/tools` | The MCP tools, shared by the local and the hosted server. |
| `packages/afterwrite` | The command line, the local MCP server and the log library for Node. |
| `apps/web` | The website, and a Cloudflare Worker with the API, accounts and hosted MCP server. |

Pages are plain files and never start the Worker. The Worker checks the key and the limits, and only then hands a file to a Durable Object to read, because the free plan gives an ordinary Worker 10 ms of computing.

## Safety

- The service uses no paid provider and holds no secrets. It runs on free plans without a payment card, so reaching a limit pauses it and cannot cost anything.
- Every API and MCP request is rate limited, wrong keys included. A Durable Object per caller counts exactly, because Cloudflare’s rate limit binding is approximate and let floods through. Daily totals for reads, new accounts and saves are kept in the database. All limits are in [`apps/web/worker/limits.ts`](apps/web/worker/limits.ts).
- Accounts have no name, email or password. Keys are stored only as hashes.
- Saved cases never hold content from a file.

## Tests

```sh
npm run typecheck
npm run build
npm test                                      # needs redis-server and redis-check-aof
npm run test:browser -w @afterwrite/web       # needs Chromium: npx playwright install chromium
npm run proof -w @afterwrite/web              # measures the numbers on the website again
```

SQLite and Redis are the reference. Small logs are cut at every byte and changed at every byte, and each answer is compared with SQLite or `redis-check-aof`.
