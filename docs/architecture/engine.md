# Engine

Takes the bytes of a log, says which writes in it are whole, where the first bad one is and why, and builds a clean copy. Everything else in Afterwrite is a way to reach it.

**Files:** `packages/engine/src/index.ts`, `packages/engine/src/model.ts`, `packages/engine/src/report.ts`

It has no dependencies and does no input or output. It gets bytes and returns values, which is why the same code runs in a browser, in Node.js and on Cloudflare. See [one engine everywhere](decisions/one-engine.md).

## What it returns

A scan is a list of units. A unit is the smallest thing recovery keeps or drops whole: a transaction, a command, a line or a record. What counts as a unit is decided by each of the [formats](formats.md).

| Status | Meaning |
| --- | --- |
| `safe` | Before the stop. The program that wrote the file would keep it. |
| `damaged` | Present, but not what was written. |
| `unfinished` | Part of a write that never completed. |
| `readable` | Intact, but after the stop. The original program would drop it. |
| `leftover` | Old bytes from an earlier use of the file, so not a loss. |

The verdict follows from those: `clean`, `torn_end` when only the last write is unfinished, or `damage_inside` when something is damaged or when intact data comes after the stop.

## Recovery

`recover` keeps the safe units. With `salvage` it also keeps the readable ones. That is never the default, because later writes may depend on the ones that were lost.

## How it fails

- A file it cannot scan at all throws `UnreadableFile`, with a message written for the person who opened it.
- It holds the whole file in memory. Each caller sets its own size limit.
- It cannot notice damage that the format itself cannot reveal, such as a changed line of JSON that is still valid JSON.
