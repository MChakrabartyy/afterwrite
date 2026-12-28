# Website

Opens a log in the browser, draws it, explains the stop and saves a clean copy. No account is needed for any of that, and the file is never uploaded.

**Files:** `apps/web/src/App.tsx`, `apps/web/src/engine.ts`, `apps/web/src/engine.worker.ts`, `apps/web/src/api.ts`, `apps/web/src/pages/home.tsx`, `apps/web/scripts/home-data.ts`, `apps/web/src/pages/file.tsx`, `apps/web/src/pages/report.tsx`, `apps/web/src/pages/account.tsx`

The [engine](engine.md) runs in a Web Worker, so a large file does not freeze the page. `ask` in `apps/web/src/engine.ts` sends it one action at a time. See [files stay in the browser](decisions/files-stay-in-the-browser.md).

For SQLite, the page also loads SQLite itself, compiled to WebAssembly. It checks the recovered database, and compares the two ways to recover row by row: which rows each choice gains, loses or changes.

The website calls the [API](api.md) only for accounts, API keys, saved cases and shared reports.

## The first page

Nothing on it is typed in by hand. During the [build](release.md), `apps/web/scripts/home-data.ts` runs the engine on the sample files and asks SQLite which orders exist after every transaction. The build stops if a sample no longer recovers to a sound database. The drawing of the comparison with SQLite comes from the last run of the [measurements](tests.md).

Colours, type and motion follow `DESIGN.md`.

## How it fails

- Files over 512 MB are turned away, with a pointer to the [command line](command-line.md). A browser tab has limited memory.
- Tables with more than 50,000 rows are compared by row count only. For the rest, the page shows the first 10 differences of each kind.
- If the API is down or at its limit, opening and recovering files still works.
