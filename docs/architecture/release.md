# Release

**Files:** `apps/web/scripts/build.ts`, `apps/web/public/_headers`, `.github/workflows/test.yml`

1. A change is a pull request. GitHub runs the [tests](tests.md) and searches the whole history for secrets.
2. Merging to `main` makes Cloudflare build and publish.
3. The build renders every page of the [website](website.md) to plain HTML, bundles the browser code, and packs the [command line](command-line.md) and the [log library](log-library.md) into one file without dependencies that installs straight from the site.
4. Cloudflare publishes the pages and the [API](api.md) together, so they always match.

## How it fails

- A failed build leaves the version before it online.
- Cloudflare does not wait for the tests. They have to pass on the pull request before it is merged.
- Preview addresses are off, so an unfinished version is never public.
