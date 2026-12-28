// Takes the picture that is shown when someone shares a link to this site.
// Needs a running site. Run: node apps/web/scripts/make-preview.ts http://localhost:8787
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.goto(process.argv[2])
await page.evaluate(() => document.fonts.ready)
for (const part of ['header nav', '.hero-line', '.crash input', '.strip-words p + p']) await page.locator(part).evaluate((e) => { e.style.display = 'none' })
await page.screenshot({ path: join(import.meta.dirname, '../public/preview.png') })
await browser.close()
