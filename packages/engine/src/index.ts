import { awlog } from './formats/awlog.ts'
import { jsonl } from './formats/jsonl.ts'
import { redisAof } from './formats/redisAof.ts'
import { mergeIntoDatabase, sqliteWal } from './formats/sqliteWal.ts'
import { Scan, UnreadableFile, type Format, type FormatName } from './model.ts'

export * from './model.ts'
export { crashAt, crashSteps, headline, report, type CrashPoint, type Report } from './report.ts'
export { plural } from './bytes.ts'

export const FORMATS: readonly Format[] = [sqliteWal, redisAof, awlog, jsonl]

export function formatOf(name: string): Format {
  const format = FORMATS.find((f) => f.name === name)
  if (!format) throw new UnreadableFile(`Unknown format "${name}". Use one of: ${FORMATS.map((f) => f.name).join(', ')}.`)
  return format
}

/** The format of a file, judged by what is in it and then by its name. */
export function detect(bytes: Uint8Array, name = ''): Format {
  if (!bytes.length) throw new UnreadableFile('This file is empty.')
  const format = FORMATS.find((f) => f.looksLike(bytes)) ?? FORMATS.find((f) => f.fileName.test(name))
  if (!format) {
    throw new UnreadableFile('This does not look like a log Afterwrite can read. '
      + `It reads: ${FORMATS.map((f) => f.title).join(', ')}.`)
  }
  return format
}

export function inspect(bytes: Uint8Array, options: { name?: string; format?: FormatName } = {}): Scan {
  const format = options.format ? formatOf(options.format) : detect(bytes, options.name)
  return format.scan(bytes)
}

export type Recovered = { bytes: Uint8Array<ArrayBuffer>; kept: number; dropped: number }

/**
 * Build a clean copy. The file passed in is never changed.
 * `salvage` also keeps what is intact after the stop. The program that wrote the file would
 * not do that: later writes may depend on the ones that were lost.
 * `database` is for SQLite: the result is then the database with the kept transactions applied.
 */
export function recover(bytes: Uint8Array, scan: Scan, options: { salvage?: boolean; database?: Uint8Array } = {}): Recovered {
  const keep = scan.units.filter((u) => u.status === 'safe' || (options.salvage && u.status === 'readable'))
  if (options.database && scan.format !== 'sqlite-wal') {
    throw new UnreadableFile('Only a SQLite log can be combined with a database.')
  }
  return {
    bytes: options.database
      ? mergeIntoDatabase(options.database, bytes, scan, keep)
      : formatOf(scan.format).rebuild(bytes, scan, keep),
    kept: keep.length,
    dropped: scan.units.length - scan.count('leftover') - keep.length,
  }
}

/** The SHA-256 of a file, so that a report can be matched to the file it describes. */
export async function fingerprint(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
