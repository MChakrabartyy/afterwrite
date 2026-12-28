import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type Page } from '@playwright/test'

const samples = join(import.meta.dirname, '../../public/samples')

/** Every test also fails on a console error, which includes anything the security policy blocks. */
const test = base.extend<{ clean: void }>({
  clean: [async ({ page }, use) => {
    const problems: string[] = []
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('status of 4')) problems.push(m.text()) })
    page.on('pageerror', (e) => problems.push(String(e)))
    await use()
    expect(problems).toEqual([])
  }, { auto: true }],
})

const opened = (page: Page) => expect(page.getByRole('navigation', { name: 'This file' })).toBeVisible()

for (const path of ['/', '/open', '/open?sample=orders.db-wal', '/open/recover?sample=orders.db-wal', '/open/crash-test?sample=jobs.aof',
  '/start', '/settings', '/cases', '/docs', '/docs/command-line', '/docs/library', '/docs/api', '/docs/mcp', '/docs/testing', '/limits', '/privacy', '/status', '/nowhere']) {
  test(`${path} is accessible and fits the screen`, async ({ page }) => {
    await page.goto(path)
    if (path.includes('sample')) await opened(page)
    await expect(page.locator('h1')).toHaveCount(1)
    const result = await new AxeBuilder({ page }).analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  })
}

test('a file from this device is read without being sent anywhere', async ({ page }) => {
  await page.goto('/')
  const sent: string[] = []
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()) })
  await page.locator('input[type=file]').first().setInputFiles(join(samples, 'training.jsonl'))
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Line 306 is damaged\. The 305 lines before it are intact/)
  await expect(page.getByText('28,603')).toBeVisible()
  expect(sent).toEqual([])
})

test('a file dropped anywhere on the first page opens', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Back to the whole file' })).toHaveCount(0)
  const drag = (type: string) => page.evaluate((type) => {
    const data = new DataTransfer()
    data.items.add(new File(['{"step":1}\n{"step":2}\n'], 'dropped.jsonl'))
    document.querySelector('.proof')!.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }))
  }, type)
  await expect(async () => {
    await drag('dragover')
    await expect(page.getByText('Let go to open it').first()).toBeVisible({ timeout: 500 })
  }).toPass()
  await drag('drop')
  await opened(page)
  await expect(page.getByText('dropped.jsonl').first()).toBeVisible()
})

test('visitors without an account never use the server', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (r) => { if (/\/(api|mcp)\b/.test(new URL(r.url()).pathname) && !r.url().includes('/docs/')) calls.push(r.url()) })
  for (const path of ['/', '/open?sample=orders.db-wal', '/cases', '/docs/api']) {
    await page.goto(path, { waitUntil: 'networkidle' })
  }
  expect(calls).toEqual([])
})

test('the first page shows the rows each crash would leave', async ({ page }) => {
  await page.goto('/')
  const [sqlite, file] = [page.getByRole('region', { name: 'What SQLite opens' }), page.getByRole('region', { name: 'What the file still holds' })]
  await expect(sqlite).toContainText('330 orders')
  await expect(sqlite).toContainText('35 orders are not here')
  await expect(file).toContainText('365 orders')
  await expect(file.locator('tbody tr').nth(3)).toHaveText('331Bilal2 × Desk lamp$64')
  // The real file has to agree with the numbers in the page.
  const { DatabaseSync } = await import('node:sqlite')
  const { cpSync, mkdtempSync } = await import('node:fs')
  const folder = mkdtempSync(join((await import('node:os')).tmpdir(), 'afterwrite-shop-'))
  for (const name of ['orders.db', 'orders.db-wal']) cpSync(join(samples, name), join(folder, name))
  const db = new DatabaseSync(join(folder, 'orders.db'))
  expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
  expect(db.prepare('SELECT count(*) AS n, max(id) AS last FROM orders').get()).toEqual({ n: 330, last: 330 })
  db.close()

  await page.getByRole('slider').press('Home')
  await expect(sqlite).toContainText('160 orders')
  await expect(file).toContainText('160 orders')
  await expect(sqlite.locator('tbody tr')).toHaveCount(8)
  await expect(page.getByText('orders are not here')).toHaveCount(0)
  await page.getByRole('button', { name: 'Back to the whole file' }).click()
  await expect(file).toContainText('365 orders')
})

test('Cases is in the menu only for people who are signed in', async ({ page }) => {
  await page.route('**/api/v1/session', (route) => route.fulfill({ json: { signedIn: true } }))
  const cases = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Cases' })
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(cases).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('afterwrite-signed-in', 'yes'))
  await page.reload()
  await expect(cases).toBeVisible()
})

test('a file that is not a log says so', async ({ page }) => {
  await page.goto('/open')
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('\x89PNG\r\n\x1a\n not a log', 'latin1') })
  await expect(page.getByRole('alert')).toContainText('This does not look like a log Afterwrite can read.')
  await page.locator('input[type=file]').setInputFiles({ name: 'empty.jsonl', mimeType: 'text/plain', buffer: Buffer.alloc(0) })
  await expect(page.getByRole('alert')).toContainText('This file is empty.')
})

test('the clean copy holds exactly the intact lines', async ({ page }) => {
  await page.goto('/open/recover?sample=training.jsonl')
  await opened(page)
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save the clean copy' }).click()
  const download = await waiting
  expect(download.suggestedFilename()).toBe('training.recovered.jsonl')
  const saved = readFileSync(await download.path())
  expect(saved.equals(readFileSync(join(samples, 'training.jsonl')).subarray(0, 28603))).toBe(true)
  await expect(page.getByRole('status').filter({ hasText: 'in your downloads' })).toContainText('It holds 305 lines')
})

test('a SQLite log goes back into its database, and SQLite accepts it', async ({ page }) => {
  await page.goto('/open/recover?sample=orders.db-wal')
  await page.getByRole('button', { name: 'Use the example’s orders.db' }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save the recovered database' }).click()
  const download = await waiting
  expect(download.suggestedFilename()).toBe('orders.recovered.db')
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(await download.path(), { readOnly: false })
  expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
  const { n } = db.prepare('SELECT count(*) AS n FROM orders').get() as { n: number }
  db.close()
  await expect(page.getByText('its integrity check passed')).toContainText(`orders has ${n} rows`)
  await expect(page.getByRole('heading', { name: 'Put it back' })).toBeVisible()
})

test('the two ways to recover a database are compared row by row', async ({ page }) => {
  await page.goto('/open/recover?sample=orders.db-wal')
  await page.getByRole('button', { name: 'Use the example’s orders.db' }).click()
  const compare = page.locator('.compare')
  await expect(compare.getByRole('heading', { name: 'What the choice changes' })).toBeVisible()
  await expect(compare).toContainText('integrity check passes for both')
  await expect(compare.getByText('Only if you keep what comes after').first()).toBeVisible()
  expect(await compare.locator('tbody tr').count()).toBeGreaterThan(0)
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('the comparison covers every table, and each copy keeps its own columns', async ({ page }, info) => {
  const { DatabaseSync } = await import('node:sqlite')
  const file = info.outputPath('shop.db')
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0')
  for (let i = 0; i < 120; i++) db.exec(`CREATE TABLE t${String(i).padStart(3, '0')} (n)`)
  db.exec("CREATE TABLE people (id, email, admin); INSERT INTO people VALUES (1, 'bob@example.com', 0); INSERT INTO t118 VALUES (9007199254740993)")
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  const base = readFileSync(file)
  db.exec('INSERT INTO t000 VALUES (1)')
  db.exec('INSERT INTO t001 VALUES (1)')
  db.exec('INSERT INTO t002 VALUES (1)') // Lost with the damaged write, whose end can't be trusted.
  db.exec("INSERT INTO t119 VALUES ('last')")
  db.exec('UPDATE t118 SET n = 9007199254740992')
  db.exec('ALTER TABLE people DROP COLUMN email')
  const log = readFileSync(`${file}-wal`)
  db.close()
  log[32 + 4120 + 500] ^= 1 // The page of the second write, after one 32-byte header and one 4,120-byte frame.

  await page.goto('/open')
  await page.locator('input[type=file]').setInputFiles({ name: 'shop.db-wal', mimeType: 'application/octet-stream', buffer: log })
  await page.getByRole('link', { name: 'Recover', exact: true }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'shop.db', mimeType: 'application/octet-stream', buffer: base })
  const compare = page.locator('.compare')
  await expect(compare.locator('summary b')).toHaveText(['people', 't118', 't119'])
  await expect(compare).toContainText('from id, email, admin to id, admin')
  const removed = compare.getByRole('region', { name: 'people: Only if you stop at the last good write' })
  await expect(removed.locator('th')).toHaveText(['id', 'email', 'admin'])
  await expect(removed.locator('td')).toHaveText(['1', 'bob@example.com', '0'])
  await expect(compare.getByRole('region', { name: 'people: Only if you keep what comes after' }).locator('th')).toHaveText(['id', 'admin'])
  await expect(compare.getByRole('region', { name: 't118: Only if you stop at the last good write' }).locator('td')).toHaveText('9007199254740993')
})

test('the crash point can be moved with the keyboard and by typing', async ({ page }) => {
  await page.goto('/open/crash-test?sample=payments.awlog')
  await opened(page)
  await page.getByLabel('Crash after byte').fill('5000')
  await page.getByRole('button', { name: 'Go to this byte' }).click()
  await expect(page.locator('.result b')).toHaveText(/^[34]\d of 95$/)
  await page.getByRole('slider').press('Home')
  await expect(page.locator('.result b')).toHaveText('0 of 95')
  await page.getByRole('slider').press('End')
  await expect(page.locator('.result b')).toHaveText('95 of 95')
  await page.getByRole('button', { name: /fewer$/ }).click()
  await expect(page.locator('.result b')).toHaveText('94 of 95')
  await page.getByRole('button', { name: /more$/ }).click()
  await expect(page.locator('.result b')).toHaveText('95 of 95')
})

test('an account can save, note, share, unshare and delete a case', async ({ page, browser }, info) => {
  await page.goto('/open?sample=orders.db-wal')
  await page.getByRole('link', { name: 'Create an account' }).click()
  await page.getByRole('button', { name: 'Create an account' }).click()
  const key = await page.locator('.secret code').innerText()
  await page.getByRole('button', { name: 'I have saved it' }).click()
  await page.getByRole('button', { name: 'Save this report' }).click()
  await page.getByRole('link', { name: 'Open the case' }).click()
  await page.getByLabel('Note').fill('Disk replaced on Monday.')
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(page.getByText('Note saved.')).toBeVisible()
  await page.getByRole('button', { name: 'Create a link' }).click()
  const link = await page.locator('.secret code').innerText()

  const other = await (await browser.newContext(info.project.use)).newPage()
  await other.goto(link)
  await expect(other.getByText('Disk replaced on Monday.')).toBeVisible()
  await expect(other.getByRole('heading', { level: 1 })).toContainText('Transaction 53 is damaged')
  await page.getByRole('button', { name: 'Stop sharing' }).click()
  await expect(page.getByRole('button', { name: 'Create a link' })).toBeVisible()
  await other.reload()
  await expect(other.getByRole('alert')).toContainText('This link does not work')

  await page.goto('/settings')
  await page.getByLabel('What is it for?').fill('Backup script')
  await page.getByRole('button', { name: 'Create a key' }).click()
  await expect(page.locator('.secret code')).toHaveText(/^awk_/)
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.goto('/start')
  await page.getByLabel('Account key').fill(key)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('link', { name: /orders\.db-wal/ }).click()
  await page.getByRole('button', { name: 'Delete this case' }).click()
  await page.getByRole('button', { name: 'Yes, delete it' }).click()
  await expect(page.getByText('Nothing saved yet.')).toBeVisible()
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await page.goto('/settings')
  await expect(page.getByText('You need to be signed in for this.')).toBeVisible()
  await page.goto('/cases')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Keep what you found, and show someone')
})

test('a late answer about an old session does not undo a new sign-in', async ({ page }) => {
  let answer = () => {}
  const late = new Promise<void>((resolve) => { answer = resolve })
  // The first question comes from a session that has ended. It is answered only after the new sign-in.
  await page.route('**/api/v1/session', async (route) => {
    if (route.request().method() === 'POST') return route.fulfill({ status: 204 })
    await late
    await route.fulfill({ json: { signedIn: false } })
  })
  await page.route('**/api/v1/cases', (route) => route.fulfill({ json: { cases: [] } }))
  await page.addInitScript(() => localStorage.setItem('afterwrite-signed-in', 'yes'))
  await page.goto('/start')
  await page.getByLabel('Account key').fill('aw-test')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Nothing saved yet.')).toBeVisible()
  const answered = page.waitForResponse((r) => r.url().endsWith('/session') && r.request().method() === 'GET')
  answer()
  await (await answered).finished()
  await page.waitForTimeout(200)
  await expect(page.getByText('Nothing saved yet.')).toBeVisible()
})

test('sign-in only continues to pages of this site', async ({ page }) => {
  // Answered here, because the real server allows one address only a few new accounts a minute.
  await page.route('**/api/v1/accounts', (route) => route.fulfill({ status: 201, json: { accountKey: 'aw-test' } }))
  await page.goto('/start?next=//example.com')
  await page.getByRole('button', { name: 'Create an account' }).click()
  await page.getByRole('button', { name: 'I have saved it' }).click()
  await expect(page).toHaveURL('/cases')
})
