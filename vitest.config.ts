import { configDefaults, defineConfig } from 'vitest/config'

// The browser tests belong to Playwright.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, 'apps/web/test/browser/**'] } })
