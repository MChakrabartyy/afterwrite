// The Afterwrite log. Numbers are little-endian.
//   File header, 24 bytes:   "AWLOG\0\0\1", first record number u64, CRC-32 of those 16 bytes, 4 zeros
//   Record header, 24 bytes: marker, payload length u32, record number u64, kind u8, 3 zeros, CRC-32
// A record's CRC-32 covers the first 20 bytes of its header and the whole payload.
import { allZero, Budget, join, preview, startsWith, view } from '../bytes.ts'
import { crc32 } from '../crc32.ts'
import { Scan, unit, UnreadableFile, type Format, type Unit } from '../model.ts'

export const HEADER = 24
export const RECORD_HEADER = 24
export const MAX_PAYLOAD = 64 * 1024 * 1024
const MAGIC = 'AWLOG\0\0\x01'
const MARKER = [0xaf, 0x7e, 0x12, 0xec]

export function encodeHeader(first: bigint): Uint8Array {
  const out = new Uint8Array(HEADER)
  for (let i = 0; i < MAGIC.length; i++) out[i] = MAGIC.charCodeAt(i)
  view(out).setBigUint64(8, first, true)
  view(out).setUint32(16, crc32(out.subarray(0, 16)), true)
  return out
}

export function encodeRecord(number: bigint, payload: Uint8Array, kind = 0): Uint8Array {
  if (payload.length > MAX_PAYLOAD) throw new RangeError('A record can hold at most 64 MB.')
  const out = new Uint8Array(RECORD_HEADER + payload.length)
  const data = view(out)
  out.set(MARKER)
  data.setUint32(4, payload.length, true)
  data.setBigUint64(8, number, true)
  out[16] = kind
  data.setUint32(20, crc32(payload, crc32(out.subarray(0, 20))), true)
  out.set(payload, RECORD_HEADER)
  return out
}

const markerAt = (bytes: Uint8Array, at: number) => MARKER.every((b, i) => at + i >= bytes.length || bytes[at + i] === b)

/** The end and number of the whole, unchanged record at `at`, or why there is none. */
function readRecord(bytes: Uint8Array, at: number): { end: number; number: bigint } | { reason: string; cutOff: boolean } {
  const left = bytes.length - at
  if (!markerAt(bytes, at)) {
    return allZero(bytes, at)
      ? { reason: 'Filled with zeros. The space was set aside, but the data never arrived.', cutOff: true }
      : { reason: 'This does not start like a record.', cutOff: false }
  }
  if (left < RECORD_HEADER) return { reason: 'The file ends inside the header of this record.', cutOff: true }
  const data = view(bytes)
  const length = data.getUint32(at + 4, true)
  if (length > MAX_PAYLOAD) return { reason: 'The recorded length is too large to be real.', cutOff: false }
  const end = at + RECORD_HEADER + length
  if (end > bytes.length) {
    return { reason: `The file ends after ${left.toLocaleString('en')} of ${(end - at).toLocaleString('en')} bytes.`, cutOff: true }
  }
  const crc = crc32(bytes.subarray(at + RECORD_HEADER, end), crc32(bytes.subarray(at, at + 20)))
  if (crc !== data.getUint32(at + 20, true)) return { reason: 'This record does not match its checksum.', cutOff: false }
  return { end, number: data.getBigUint64(at + 8, true) }
}

/** The next whole record, or the end of the file. Checking false starts uses up the budget. */
function findNext(bytes: Uint8Array, from: number, after: bigint, budget: Budget): number {
  for (let at = bytes.indexOf(MARKER[0], from); at >= 0; at = bytes.indexOf(MARKER[0], at + 1)) {
    if (!markerAt(bytes, at)) continue
    const record = readRecord(bytes, at)
    if ('end' in record && record.number > after) return at
    // Only a wrong checksum means that the whole payload was read.
    if ('reason' in record && !record.cutOff && !budget.spend(Math.min(view(bytes).getUint32(at + 4, true), bytes.length))) break
  }
  return bytes.length
}

export function firstNumber(bytes: Uint8Array): bigint {
  if (bytes.length < HEADER) throw new UnreadableFile('This log ends inside its own 24-byte header, so it holds no records.')
  const data = view(bytes)
  if (!startsWith(bytes, MAGIC) || data.getUint32(16, true) !== crc32(bytes.subarray(0, 16)) || !allZero(bytes, 20, HEADER)) {
    throw new UnreadableFile("The log's own header is damaged.")
  }
  return data.getBigUint64(8, true)
}

function scan(bytes: Uint8Array): Scan {
  let expected = firstNumber(bytes)
  const units: Unit[] = []
  let position = HEADER
  let stopped = false
  const budget = new Budget(bytes)
  while (position < bytes.length) {
    const start = position
    const record = readRecord(bytes, start)
    if ('reason' in record) {
      position = findNext(bytes, start + 1, expected - 1n, budget)
      const torn = record.cutOff && position === bytes.length && !budget.spent
      units.push(unit(start, position, torn ? 'unfinished' : 'damaged', { reason: record.reason + budget.note }))
      stopped = true
      continue
    }
    position = record.end
    const missing: boolean = !stopped && record.number !== expected
    stopped ||= missing
    units.push(unit(start, position, stopped ? 'readable' : 'safe', {
      reason: missing ? `Record ${expected} is missing. The next one in the file is ${record.number}.` : undefined,
      details: { record: record.number.toString() },
    }))
    expected = record.number + 1n
  }
  return new Scan('afterwrite-log', bytes.length, HEADER, units)
}

export const awlog: Format = {
  name: 'afterwrite-log',
  title: 'Afterwrite log',
  unitName: 'record',
  extension: 'awlog',
  fileName: /\.awlog$/i,
  looksLike: (bytes) => startsWith(bytes, MAGIC),
  scan,
  label: (bytes, u) => preview(bytes, u.start + RECORD_HEADER, u.end),
  rebuild(bytes, _scan, keep) {
    const first = firstNumber(bytes)
    return join([bytes.subarray(0, HEADER), ...keep.map((u, i) =>
      encodeRecord(first + BigInt(i), bytes.subarray(u.start + RECORD_HEADER, u.end), bytes[u.start + 16]))])
  },
}
