# Command line

Reads logs on the person's own computer: `inspect`, `recover`, `crash-test` and `mcp`.

**Files:** `packages/afterwrite/src/cli.ts`, `packages/afterwrite/src/crashTest.ts`, `packages/afterwrite/src/files.ts`, `packages/afterwrite/src/mcp.ts`

`inspect` and `recover` print or save what the [engine](engine.md) returns. `mcp` starts a local server with the shared [MCP tools](mcp-tools.md).

`crash-test` is for people whose own program reads a log. It cuts the file at many points, gives each piece to that program in a new folder, and reports the smallest cut where the program fails. By default it tries about 400 cuts around the ends of units, where mistakes hide. A run that takes longer than 30 seconds counts as a failure.

## How it fails

- It never replaces a file. If the output exists, it stops and asks for another name.
- It reads files up to 2 GB.
- The exit code is 0 when nothing is missing, 1 for an unfinished end or failed cuts, 2 for damage inside and 3 for a mistake in the command.
