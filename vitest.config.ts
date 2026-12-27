import { configDefaults, defineConfig } from 'vitest/config'

// The browser tests belong to Playwright. Some tests start Cloudflare's own tools, which takes seconds.
export default defineConfig({ test: { testTimeout: 20_000, exclude: [...configDefaults.exclude, 'apps/web/test/browser/**'] } })
