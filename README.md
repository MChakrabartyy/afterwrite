# Afterwrite

Open the log a crash left behind, see the exact byte where the last good write ends and why, and save a clean copy.

It reads SQLite write-ahead logs, Redis append-only files, JSON Lines, and its own crash-safe log. The website reads files in the browser and never uploads them. The same engine runs on the command line, in a web API and in an MCP server for AI assistants.

**[Open Afterwrite](https://afterwrite.maniishaachakraborty.workers.dev)** and try it on a damaged sample, or on your own file.

![The first page of the website: a damaged SQLite log drawn from its first byte to its last, with the 330 orders SQLite shows beside the 365 the file still holds](docs/screenshot.png)

## Architecture

<a href="docs/architecture/README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/architecture/map-dark.svg"><img src="docs/architecture/map-light.svg" alt="Graph of the parts of Afterwrite and the links between them"></picture></a>

Each dot is a note about one part or one decision, and the lines are the links between them. [Start with the index](docs/architecture/README.md), or open `docs/architecture` as a vault in Obsidian. The shortest way in is [the engine](docs/architecture/engine.md), [the flows](docs/architecture/flows.md) and [security](docs/architecture/security.md).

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

| Folder | What is in it |
| --- | --- |
| `packages/engine` | Reads, explains and repairs logs. No dependencies, no input or output. |
| `packages/tools` | The MCP tools, shared by the local and the hosted server. |
| `packages/afterwrite` | The command line, the local MCP server and the log library for Node.js. |
| `apps/web` | The website, and a Cloudflare Worker with the API, accounts and hosted MCP server. |

## Tests

```sh
npm run typecheck
npm run build
npm test                                      # needs redis-server and redis-check-aof
npm run test:browser -w @afterwrite/web       # needs Chromium: npx playwright install chromium
npm run proof -w @afterwrite/web              # measures the numbers on the website again
```

SQLite and Redis are the reference. Small logs are cut at every byte and changed at every byte, and each answer is compared with SQLite or `redis-check-aof`. [What the tests cover, and what they don't](docs/architecture/tests.md).
