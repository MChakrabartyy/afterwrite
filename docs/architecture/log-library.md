# Log library

An append-only log for Node.js programs. When `append` returns, the record is on the disk.

**Files:** `packages/afterwrite/src/log.ts`, `packages/afterwrite/types.d.ts`

It writes the Afterwrite format described in [formats](formats.md), and uses the [engine](engine.md) to read the log each time it is opened.

## What happens on open

1. It takes a lock file, so that two programs cannot write to one log.
2. It scans the log. Every append waits for the disk, so a crash can only spoil the last record.
3. If the last record is unfinished, it saves those bytes beside the log as `.trimmed-1`, and then removes them.
4. If intact records come after the bad one, a crash cannot be the cause. It refuses to open the log and changes nothing.

## How it fails

- After a failed write or sync the log refuses more work until it is opened again. The system may forget the data after a failed sync and report success the next time.
- Waiting for the disk on every record is slow. That is the price of the promise.
- It was tested by killing the writing program 100 times. It was not tested by cutting the power, so it relies on the disk doing what it reports. See [tests](tests.md).
