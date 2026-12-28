// Works out what the first page shows from the sample files themselves, so that the page can only show what the engine finds.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { inspect, recover, report, type Scan } from '@afterwrite/engine'
import { SAMPLES } from '../src/samples.ts'

type Order = [id: number, customer: string, item: string, quantity: number, cents: number]
const EARLIER_ROWS = 8

/** The orders in the database after each transaction, read by SQLite. */
function ordersAfterEach(log: Uint8Array, database: Uint8Array, scan: Scan) {
  const folder = mkdtempSync(join(tmpdir(), 'afterwrite-home-'))
  const read = (bytes: Uint8Array): Order[] => {
    // Marked as not using a log, because the log is already folded in.
    const copy = bytes.slice()
    copy[18] = copy[19] = 1
    const file = join(folder, 'orders.db')
    writeFileSync(file, copy)
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('The sample does not recover to a sound database.')
      return db.prepare('SELECT id, customer, item, quantity, cents FROM orders ORDER BY id').all()
        .map((r) => [r.id, r.customer, r.item, r.quantity, r.cents] as Order)
    } finally {
      db.close()
    }
  }
  try {
    const before = read(database)
    let rows = before
    const counts = scan.units.map((unit) => {
      const part = log.slice(0, unit.end)
      rows = read(recover(part, inspect(part, { format: 'sqlite-wal' }), { salvage: true, database }).bytes)
      return rows.length
    })
    // The page counts rows by their number, so a sample with gaps would make it wrong.
    if (rows.some(([id], i) => id !== i + 1)) throw new Error('The sample orders are not numbered from 1 without gaps.')
    return { before: before.length, counts, rows: rows.slice(before.length - EARLIER_ROWS) }
  } finally {
    rmSync(folder, { recursive: true })
  }
}

/** What the command line prints. It ends with an error code for a damaged file, so only the text says whether it worked. */
function terminal(samples: string) {
  const { stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, '../../../packages/afterwrite/src/cli.ts'), 'inspect', 'orders.db-wal'],
    { cwd: samples, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } })
  if (!stdout.includes('Last good write')) throw new Error(`The command line failed on the sample. ${stderr}`)
  return stdout.trimEnd()
}

export function homeData(samples: string) {
  const bytes = (name: string) => new Uint8Array(readFileSync(join(samples, name)))
  const files = SAMPLES.map(({ file }) => {
    const content = bytes(file)
    const scan = inspect(content, { name: file })
    const { title, headline } = report(content, scan)
    return { file, title, headline, size: scan.size, marks: scan.units.map(({ start, end, status }) => ({ start, end, status })) }
  })
  const log = bytes('orders.db-wal')
  const scan = inspect(log, { format: 'sqlite-wal' })
  return {
    format: scan.format, size: scan.size, headerEnd: scan.headerEnd,
    units: scan.units.map(({ start, end, complete, status }) => ({ start, end, complete, status })),
    orders: ordersAfterEach(log, bytes('orders.db'), scan),
    files,
    terminal: terminal(samples),
  }
}
