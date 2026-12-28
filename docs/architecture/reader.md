# Reader

A Durable Object that reads files for the [API](api.md) and runs the hosted MCP server. Each account has its own, so one account's heavy file does not hold up another's.

**Files:** `apps/web/worker/reader.ts`, `apps/web/worker/mcp.ts`

It runs the [engine](engine.md) and the shared [MCP tools](mcp-tools.md). It is separate from the Worker because reading a file can take longer than an ordinary Worker may compute on the free plan. See [heavy work in Durable Objects](decisions/heavy-work-in-durable-objects.md).

Only the Worker can reach it. The Worker sets the account on each request it forwards, and replaces any value the caller sent.

## How it fails

- It keeps nothing. Files are read in memory and are gone when the answer is sent.
- Files over 512 KB are refused, with a pointer to the website and the command line.
- Each MCP tool call that opens a file uses one read from the daily [limits](limits.md).
- MCP answers are one JSON message each. Long-lived streams are off, because they would use up the daily allowance.
