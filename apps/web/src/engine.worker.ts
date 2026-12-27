// Runs the recovery engine off the main thread. The opened file lives here and is never uploaded.
import {
  crashAt, crashSteps, fingerprint, formatOf, inspect, recover, report, UnreadableFile, type Scan, type Status, type Unit,
} from '@afterwrite/engine'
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

/** Opens the recovered database with SQLite itself, compiled to WebAssembly. */
async function checkDatabase(bytes: Uint8Array): Promise<DatabaseCheck> {
  const { default: start } = await import('sql.js')
  const sql = await start({ locateFile: () => sqlWasm })
  // SQLite cannot open a database that is marked as using a log from memory, so this copy is marked as not using one.
  const copy = bytes.slice()
  copy[18] = copy[19] = 1
  const db = new sql.Database(copy)
  try {
    const message = String(db.exec('PRAGMA integrity_check')[0].values[0][0])
    const names = db.exec("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 30")[0]?.values ?? []
    const tables = names.map(([name]) => ({
      name: String(name), rows: Number(db.exec(`SELECT count(*) FROM "${String(name).replaceAll('"', '""')}"`)[0].values[0][0]),
    }))
    return { healthy: message === 'ok', message, tables }
  } catch (error) {
    return { healthy: false, message: (error as Error).message, tables: [] }
  } finally {
    db.close()
  }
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
    return { report: report(bytes, scan), marks, steps: crashSteps(scan), milliseconds, fingerprint: await fingerprint(bytes) }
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
  async recover(salvage: boolean, database?: Blob) {
    const { bytes, scan } = current()
    const base = database && new Uint8Array(await database.arrayBuffer())
    const result = recover(bytes, scan, { salvage, database: base })
    return { ...result, check: base ? await checkDatabase(result.bytes) : undefined }
  },
}

export type Actions = typeof actions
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
