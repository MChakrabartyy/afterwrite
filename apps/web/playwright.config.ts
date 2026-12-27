import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

const installed = '/opt/pw-browsers/chromium'
export default defineConfig({
  testDir: 'test/browser',
  timeout: 30_000,
  workers: 2,
  // Visitors share one address here, and the site allows a new account only a few times a minute.
  globalSetup: './test/browser/setup.ts',
  use: { baseURL: 'http://localhost:8941', launchOptions: existsSync(installed) ? { executablePath: installed } : {} },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
})
