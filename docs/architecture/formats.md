# Formats

One reader for each kind of log. Each finds the units in a file, gives the reason for the first bad one, and can write a clean file again. The [engine](engine.md) picks the reader by what is in the file, and only then by its name.

**Files:** `packages/engine/src/formats/sqliteWal.ts`, `packages/engine/src/formats/redisAof.ts`, `packages/engine/src/formats/jsonl.ts`, `packages/engine/src/formats/awlog.ts`, `packages/engine/src/bytes.ts`, `packages/engine/src/crc32.ts`

| Format | One unit | How a bad write shows |
| --- | --- | --- |
| SQLite write-ahead log | transaction | Each page has a checksum that continues from the page before it. |
| Redis append-only file | command, or everything from `MULTI` to `EXEC` | The lengths in the file no longer match what follows them. |
| JSON Lines | line | The line is not text or not valid JSON. |
| Afterwrite log | record | A CRC-32 checksum in a 24-byte header. The [log library](log-library.md) writes this format. |

## SQLite needs the most care

- The checksums form a chain, so one bad page makes every later page look wrong. To read past it, the reader continues from both possible values: the one on disk and the one it computed.
- A transaction ends with a marker in its last page. If that page is damaged, the marker can't be trusted, so the transaction is grouped with the next one instead of guessing.
- A clean copy gets a new checksum chain. Without it, SQLite would stop where the kept parts meet.
- With the database at hand, `mergeIntoDatabase` applies the kept transactions to a copy of it, as a SQLite checkpoint would.

## How it fails

- A file can be built to make a reader do the same work over and over. After damage, the Redis and Afterwrite readers search for the next intact unit with a fixed budget, and say so when they give up. `packages/engine/test/hostile.test.ts` covers this.
- SQLite and Redis are the judges of what is right. See [the original program is the reference](decisions/original-program-is-the-reference.md).
