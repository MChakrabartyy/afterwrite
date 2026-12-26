import { allZero, join, preview } from '../bytes.ts'
import { Scan, unit, type Format, type Unit } from '../model.ts'

const NEWLINE = 10
const decoder = new TextDecoder('utf-8', { fatal: true })
const isSpace = (byte: number) => byte === 32 || byte === 9 || byte === 13 || byte === NEWLINE
const startsNumber = (byte: number) => byte === 45 || (byte >= 48 && byte <= 57)

function problemWith(line: Uint8Array): string | undefined {
  if (allZero(line)) return 'Filled with zeros. The space was set aside, but the data never arrived.'
  let value: string
  try {
    value = decoder.decode(line)
  } catch {
    return 'Contains bytes that are not text.'
  }
  try {
    JSON.parse(value)
  } catch (error) {
    return error instanceof SyntaxError ? 'Not valid JSON.' : 'Nested too deeply to read.'
  }
}

function scan(bytes: Uint8Array): Scan {
  const units: Unit[] = []
  let position = 0
  let stopped = false
  let blankFrom: number | undefined
  while (position < bytes.length) {
    const newline = bytes.indexOf(NEWLINE, position)
    const ended = newline >= 0
    const end = ended ? newline + 1 : bytes.length
    let from = position
    let to = end
    while (from < to && isSpace(bytes[from])) from++
    while (to > from && isSpace(bytes[to - 1])) to--
    if (from === to) {
      // A blank line holds nothing to lose, so it travels with the line beside it.
      const last = units.at(-1)
      if (last) last.end = end
      else blankFrom ??= position
      position = end
      continue
    }
    let problem = problemWith(bytes.subarray(from, to))
    // "12" may be the start of "123". Every other kind of value shows its own end.
    const open = startsNumber(bytes[from])
    if (!problem && open && !ended) problem = 'The file ends before this line does.'
    const status = !problem ? (stopped ? 'readable' : 'safe') : ended ? 'damaged' : 'unfinished'
    if (problem) stopped = true
    units.push(unit(blankFrom ?? position, end, status, { complete: open ? end : to, reason: problem }))
    blankFrom = undefined
    position = end
  }
  return new Scan('jsonl', bytes.length, 0, units)
}

export const jsonl: Format = {
  name: 'jsonl',
  title: 'JSON Lines',
  unitName: 'line',
  extension: 'jsonl',
  fileName: /\.(jsonl|ndjson)$/i,
  looksLike(bytes) {
    const sample = bytes.subarray(0, 65536)
    const newline = sample.indexOf(NEWLINE)
    const first = newline < 0 ? sample : sample.subarray(0, newline)
    return (first[0] === 0x7b || first[0] === 0x5b) && !problemWith(first)
  },
  scan,
  label: (bytes, u) => preview(bytes, u.start, u.end),
  rebuild(bytes, _scan, keep) {
    const kept = join(keep.map((u) => bytes.subarray(u.start, u.end)))
    // Without a line break, the next program to append would join its line to the last one.
    return kept.length && kept.at(-1) !== NEWLINE ? join([kept, Uint8Array.of(NEWLINE)]) : kept
  },
}
