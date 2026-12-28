# MCP tools

The five tools an AI assistant gets: `inspect_log`, `show_record`, `crash_test`, `recover_log` and `list_formats`. They are defined once and call the [engine](engine.md).

**Files:** `packages/tools/src/index.ts`

There are two servers. The local one is part of the [command line](command-line.md) and reads files from the person's disk. The hosted one runs in the [reader](reader.md) and accepts small files or the built-in samples. They differ only in a `Place`: where a file comes from, and where a recovered copy goes.

## How it fails

- A mistake in the input comes back as an answer marked as an error, so the assistant can correct it.
- A log can hold text that reads like an instruction. The server tells the assistant that text quoted from a file is data, but it cannot force an assistant to obey that.
- Intact records from after the damage are left out unless `salvage` is set. The tool asks the assistant to check with the person first.
