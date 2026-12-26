// SQLite write-ahead log: https://www.sqlite.org/fileformat2.html#the_write_ahead_log
// Every page in the log ("frame") carries a checksum that continues from the one before it,
// so SQLite stops at the first mismatch and ignores everything after it.
import { allZero, hex, plural, startsWith, view } from '../bytes.ts'
import { Scan, unit, UnreadableFile, type Format, type Unit } from '../model.ts'

const HEADER = 32
const FRAME_HEADER = 24
const LITTLE = 0x377f0682
const BIG = 0x377f0683

type Sum = readonly [number, number]
type Header = { little: boolean; pageSize: number; salt: Sum; sum: Sum }

function checksum(data: DataView, start: number, end: number, little: boolean, seed: Sum): Sum {
  let [a, b] = seed
  for (let at = start; at < end; at += 8) {
    a = (a + data.getUint32(at, little) + b) >>> 0
    b = (b + data.getUint32(at + 4, little) + a) >>> 0
  }
  return [a, b]
}

const pair = (data: DataView, at: number): Sum => [data.getUint32(at), data.getUint32(at + 4)]
const same = (a: Sum, b: Sum) => a[0] === b[0] && a[1] === b[1]
const show = (sum: Sum) => sum.map((n) => n.toString(16).padStart(8, '0')).join(' ')

function readHeader(bytes: Uint8Array): Header {
  if (startsWith(bytes, 'SQLite format 3')) {
    throw new UnreadableFile('This is the database itself. Open the file next to it whose name ends in -wal.')
  }
  if (bytes.length < HEADER) {
    throw new UnreadableFile('This log ends inside its own 32-byte header, so it holds no saved changes.')
  }
  const data = view(bytes)
  const magic = data.getUint32(0)
  if (magic !== LITTLE && magic !== BIG) throw new UnreadableFile('This does not start like a SQLite write-ahead log.')
  const little = magic === LITTLE
  const sum = pair(data, 24)
  if (!same(checksum(data, 0, 24, little, [0, 0]), sum)) {
    throw new UnreadableFile("The log's own header is damaged, so SQLite would ignore the whole file.")
  }
  const pageSize = data.getUint32(8)
  if (data.getUint32(4) !== 3007000 || pageSize < 512 || pageSize > 65536 || pageSize & (pageSize - 1)) {
    throw new UnreadableFile('This log uses a version or page size that SQLite does not define.')
  }
  return { little, pageSize, salt: pair(data, 16), sum }
}

/** SQLite adds one to the first salt, and picks a new second one, each time it starts the log again. */
function isOlder(salt: Sum, current: Sum): boolean {
  const restarts = (current[0] - salt[0]) >>> 0
  return restarts > 0 && restarts < 1 << 20 && salt[1] !== current[1]
}

const why = (damage: Record<string, unknown>) => `Page ${damage.frame} does not match its checksum.`

function scan(bytes: Uint8Array): Scan {
  const { little, pageSize, salt, sum } = readHeader(bytes)
  const data = view(bytes)
  const stride = FRAME_HEADER + pageSize
  const at = (frame: number) => HEADER + frame * stride

  // Everything after the last frame with this log's salts is old, unwritten or damaged.
  let frames = Math.floor((bytes.length - HEADER) / stride)
  while (frames && !same(pair(data, at(frames - 1) + 8), salt)) frames--

  const units: Unit[] = []
  let first = 0
  let damage: Record<string, unknown> | undefined
  let stopped = false
  let seeds: Sum[] = [sum]
  const add = (end: number, status: Unit['status'], count: number, reason?: string, databasePages?: number) => {
    units.push(unit(at(first), end, status, {
      parts: count,
      reason,
      details: { firstFrame: first + 1, lastFrame: first + count, ...(databasePages && { databasePages }), ...(damage && { damage }) },
    }))
  }

  for (let i = 0; i < frames; i++) {
    const start = at(i)
    const page = data.getUint32(start)
    const databasePages = data.getUint32(start + 4)
    const stored = pair(data, start + 16)
    let computed: Sum = stored
    let good = false
    for (const seed of seeds) {
      computed = checksum(data, start + FRAME_HEADER, start + stride, little, checksum(data, start, start + 8, little, seed))
      good = same(computed, stored)
      if (good) break
    }
    good &&= page > 0 && same(pair(data, start + 8), salt)
    if (!good) {
      damage ??= {
        frame: i + 1, databasePage: page, byte: start,
        stored: show(stored), computed: show(computed), header: hex(bytes.subarray(start, start + FRAME_HEADER)),
      }
    }
    // After a mismatch, the next frame may continue from what is on disk or from what
    // should have been there, depending on which part of this one was damaged.
    seeds = good ? [stored] : [stored, computed]
    if (good && databasePages) {
      add(at(i + 1), damage ? 'damaged' : stopped ? 'readable' : 'safe', i + 1 - first, damage && why(damage), databasePages)
      stopped ||= damage !== undefined
      first = i + 1
      damage = undefined
    }
  }

  const tail = at(frames)
  const rest = bytes.length - tail
  const old = rest >= 16 && isOlder(pair(data, tail + 8), salt)
  const zeros = rest > 0 && allZero(bytes, tail)
  const end = old ? tail : bytes.length
  if (first < frames || end > tail) {
    const count = frames - first + Math.ceil((end - tail) / stride)
    if (damage) {
      add(end, 'damaged', count, why(damage))
    } else if (end === tail) {
      add(end, 'unfinished', count, 'The transaction never finished, so SQLite ignores it.')
    } else if (zeros) {
      add(end, 'unfinished', count, 'Filled with zeros. The space was set aside, but the data never arrived.')
    } else if (rest < stride) {
      add(end, 'unfinished', count, `The last page is cut off after ${rest.toLocaleString('en')} of ${stride.toLocaleString('en')} bytes.`)
    } else {
      damage = { frame: frames + 1, byte: tail, header: hex(bytes.subarray(tail, tail + FRAME_HEADER)) }
      add(end, 'damaged', count, `Page ${frames + 1} is not marked as belonging to this log.`)
    }
  }
  if (old) {
    units.push(unit(tail, bytes.length, 'leftover', {
      parts: Math.ceil(rest / stride),
      reason: 'Left from before SQLite last started this log again. Nothing was lost.',
    }))
  }
  return new Scan('sqlite-wal', bytes.length, HEADER, units, { pageSize, frames })
}

export const sqliteWal: Format = {
  name: 'sqlite-wal',
  title: 'SQLite write-ahead log',
  unitName: 'transaction',
  extension: 'db-wal',
  fileName: /-wal$/i,
  looksLike: (bytes) => startsWith(bytes, 'SQLite format 3')
    || (bytes.length >= 4 && (view(bytes).getUint32(0) | 1) === BIG),
  scan,
  label: (_bytes, u) => (u.status === 'leftover' ? 'Old data' : plural(u.parts, 'page')),
  rebuild(bytes, { details }, keep) {
    // A new log needs a new checksum chain, or SQLite would stop where the kept parts meet.
    const { little, sum } = readHeader(bytes)
    const stride = FRAME_HEADER + details.pageSize
    const out = new Uint8Array(HEADER + keep.reduce((n, u) => n + u.end - u.start, 0))
    const target = view(out)
    out.set(bytes.subarray(0, HEADER))
    let chain = sum
    let at = HEADER
    for (const u of keep) {
      out.set(bytes.subarray(u.start, u.end), at)
      for (const end = at + u.end - u.start; at < end; at += stride) {
        chain = checksum(target, at + FRAME_HEADER, at + stride, little, checksum(target, at, at + 8, little, chain))
        target.setUint32(at + 16, chain[0])
        target.setUint32(at + 20, chain[1])
      }
    }
    return out
  },
}

/** Apply the kept transactions to the database, as a SQLite checkpoint would. */
export function mergeIntoDatabase(database: Uint8Array, log: Uint8Array, scan: Scan, keep: Unit[]): Uint8Array<ArrayBuffer> {
  const { pageSize } = scan.details
  if (database.length) {
    if (!startsWith(database, 'SQLite format 3\0') || database.length < 100) {
      throw new UnreadableFile('The second file is not a SQLite database.')
    }
    const declared = view(database).getUint16(16)
    if ((declared === 1 ? 65536 : declared) !== pageSize) {
      throw new UnreadableFile('This database and log do not belong together: their page sizes differ.')
    }
  }
  const last = keep.at(-1)
  if (!last) return new Uint8Array(database)
  const data = view(log)
  const pages = new Map<number, number>()
  for (const u of keep) {
    for (let at = u.start; at < u.end; at += FRAME_HEADER + pageSize) pages.set(data.getUint32(at), at + FRAME_HEADER)
  }
  const size = last.details!.databasePages as number
  // Every page of the result comes from the database or the log, which bounds its size.
  if (size * pageSize > database.length + pages.size * pageSize) {
    throw new UnreadableFile('This database is too short for the log. Check that the two files were copied at the same time.')
  }
  const out = new Uint8Array(size * pageSize)
  out.set(database.subarray(0, out.length))
  for (const [page, at] of pages) if (page <= size) out.set(log.subarray(at, at + pageSize), (page - 1) * pageSize)
  return out
}
