// Runs the recovery engine off the main thread. The opened file lives here and is never uploaded.
import {
  crashAt, fingerprint, formatOf, inspect, recover, report, UnreadableFile, type Scan, type Status, type Unit,
} from '@afterwrite/engine'
import type { Database } from 'sql.js'
import sqlWasm from 'sql.js/dist/sql-wasm.wasm?url'

const MOST_MARKS = 400
const HEX_BYTES = 256

let open: { name: string; bytes: Uint8Array; scan: Scan } | undefined
const current = () => {
  if (!open) throw new UnreadableFile('No file is open.')
  return open
}

const row = (u: Unit) => {
  const { bytes, scan } = current()
  return { number: u.number, start: u.start, end: u.end, status: u.status, parts: u.parts, reason: u.reason, label: formatOf(scan.format).label(bytes, u) }
}
export type Row = ReturnType<typeof row>

export type DatabaseCheck = { healthy: boolean; message: string; tables: { name: string; rows: number }[] }

/** Opens a database with SQLite itself, compiled to WebAssembly. */
async function openDatabase(bytes: Uint8Array): Promise<Database> {
  const { default: start } = await import('sql.js')
  const sql = await start({ locateFile: () => sqlWasm })
  // SQLite cannot open a database that is marked as using a log from memory, so this copy is marked as not using one.
  const copy = bytes.slice()
  copy[18] = copy[19] = 1
  return new sql.Database(copy)
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`

function check(db: Database): DatabaseCheck {
  try {
    const message = String(db.exec('PRAGMA integrity_check')[0].values[0][0])
    const names = db.exec("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name LIMIT 100")[0]?.values ?? []
    const tables = names.map(([name]) => ({ name: String(name), rows: Number(db.exec(`SELECT count(*) FROM ${quoted(String(name))}`)[0].values[0][0]) }))
    return { healthy: message === 'ok', message, tables }
  } catch (error) {
    return { healthy: false, message: (error as Error).message, tables: [] }
  }
}

const MOST_COMPARED = 50_000
const MOST_SHOWN = 10
type Cells = string[]
export type TableDifference = {
  name: string; columns: string[]; strict: number; salvaged: number
  /** Undefined when the table is too large to compare row by row. */
  added?: Cells[]; removed?: Cells[]; addedCount?: number; removedCount?: number
}

const show = (value: unknown) => value === null ? 'NULL' : value instanceof Uint8Array ? `${value.length} bytes` : String(value).slice(0, 80)

/** Whole rows, counted, because a table can hold the same row twice. */
function readRows(db: Database, name: string) {
  const statement = db.prepare(`SELECT * FROM ${quoted(name)}`)
  const rows = new Map<string, { count: number; cells: Cells }>()
  try {
    while (statement.step()) {
      const values = statement.get()
      const key = JSON.stringify(values.map((v) => (v instanceof Uint8Array ? [...v] : [typeof v, v])))
      const row = rows.get(key)
      if (row) row.count++
      else rows.set(key, { count: 1, cells: values.map(show) })
    }
    return { columns: statement.getColumnNames(), rows }
  } finally {
    statement.free()
  }
}

type Rows = ReturnType<typeof readRows>['rows']
function missingFrom(other: Rows, rows: Rows) {
  const cells: Cells[] = []
  let count = 0
  for (const [key, row] of rows) {
    const extra = row.count - (other.get(key)?.count ?? 0)
    if (extra <= 0) continue
    count += extra
    if (cells.length < MOST_SHOWN) cells.push(row.cells)
  }
  return { cells, count }
}

function differences(strict: Database, salvaged: Database, before: DatabaseCheck, after: DatabaseCheck): TableDifference[] {
  const names = [...new Set([...before.tables, ...after.tables].map((t) => t.name))]
  return names.map((name) => {
    const [a, b] = [before, after].map((c) => c.tables.find((t) => t.name === name)?.rows)
    const base = { name, columns: [], strict: a ?? 0, salvaged: b ?? 0 }
    if (Math.max(base.strict, base.salvaged) > MOST_COMPARED) return base
    const old = a === undefined ? undefined : readRows(strict, name)
    const now = b === undefined ? undefined : readRows(salvaged, name)
    const added = missingFrom(old?.rows ?? new Map(), now?.rows ?? new Map())
    const removed = missingFrom(now?.rows ?? new Map(), old?.rows ?? new Map())
    return { ...base, columns: (now ?? old)!.columns, added: added.cells, addedCount: added.count, removed: removed.cells, removedCount: removed.count }
  })
}

const actions = {
  async open(file: Blob, name: string) {
    open = undefined
    const bytes = new Uint8Array(await file.arrayBuffer())
    const start = performance.now()
    const scan = inspect(bytes, { name })
    const milliseconds = performance.now() - start
    open = { name, bytes, scan }
    const marks = scan.units.length <= MOST_MARKS
      ? scan.units.map(({ start, end, status }) => ({ start, end, status }))
      : scan.segments().slice(0, MOST_MARKS).map(({ start, end, status }) => ({ start, end, status }))
    return { report: report(bytes, scan), marks, milliseconds, fingerprint: await fingerprint(bytes) }
  },
  rows(status: Status | 'all', from: number, most: number) {
    const { scan } = current()
    const found = status === 'all' ? scan.units : scan.units.filter((u) => u.status === status)
    return { total: found.length, rows: found.slice(from, from + most).map(row) }
  },
  unit(number: number) {
    const { bytes, scan } = current()
    const unit = scan.units[number - 1]
    return { ...row(unit), details: unit.details, bytes: bytes.slice(unit.start, Math.min(unit.end, unit.start + HEX_BYTES)) }
  },
  crash: (cut: number) => crashAt(current().scan, cut),
  /** The byte where one more unit, or one fewer, would survive. */
  step(cut: number, by: 1 | -1) {
    const { scan } = current()
    const kept = scan.survivorsAt(cut).kept + by
    return kept <= 0 ? 0 : kept > scan.count('safe') ? scan.size : scan.units[kept - 1].complete
  },
  async recover(salvage: boolean, database?: Blob) {
    const { bytes, scan } = current()
    const base = database && new Uint8Array(await database.arrayBuffer())
    const result = recover(bytes, scan, { salvage, database: base })
    if (!base) return { ...result, check: undefined }
    const db = await openDatabase(result.bytes)
    try {
      return { ...result, check: check(db) }
    } finally {
      db.close()
    }
  },
  /** What the two ways to recover a SQLite log would leave in the database. */
  async compare(database: Blob) {
    const { bytes, scan } = current()
    const base = new Uint8Array(await database.arrayBuffer())
    const strict = await openDatabase(recover(bytes, scan, { database: base }).bytes)
    const salvaged = await openDatabase(recover(bytes, scan, { database: base, salvage: true }).bytes)
    try {
      const [before, after] = [check(strict), check(salvaged)]
      return { strict: before, salvaged: after, tables: before.healthy && after.healthy ? differences(strict, salvaged, before, after) : [] }
    } finally {
      strict.close()
      salvaged.close()
    }
  },
}

export type Actions = typeof actions
export type Comparison = Awaited<ReturnType<Actions['compare']>>
export type Opened = Awaited<ReturnType<Actions['open']>>

addEventListener('message', async ({ data: { id, action, input } }) => {
  try {
    const value = await (actions[action as keyof Actions] as (...input: unknown[]) => unknown)(...input)
    postMessage({ id, value })
  } catch (error) {
    const known = error instanceof UnreadableFile
    if (!known) console.error(error)
    postMessage({ id, error: known ? error.message : 'Afterwrite could not read this file. It may be too large for this browser. The command line version reads larger files.' })
  }
})
