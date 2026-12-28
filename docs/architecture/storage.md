# Storage

A Cloudflare D1 database with five tables.

**Files:** `apps/web/migrations/0001_start.sql`

| Table | What is in it |
| --- | --- |
| `accounts` | A hash of the account key, and when it was made |
| `sessions` | A hash of each session, and when it ends |
| `api_keys` | A hash of each key, its name and its last four characters |
| `cases` | Saved reports, notes and share links |
| `daily` | Counts for the daily [limits](limits.md) |

It never holds a log, or a quote from one.

## How it fails

- Deleting an account deletes its sessions, keys and cases, through foreign keys.
- An account can hold 50 cases and 5 API keys. The insert checks the count itself, so two at once cannot go past it.
- Old counts and ended sessions are removed when somebody creates an account. Nothing runs on a schedule.
- Changes to the tables are applied by hand before a [release](release.md) that needs them.
