/**
 * safe:       before the stop, so the program that wrote the file would keep it
 * damaged:    present, but not what was written
 * unfinished: part of a write that never completed
 * readable:   intact, but after the stop, so the program that wrote the file drops it
 * leftover:   old bytes from an earlier use of the file, so not a loss
 */
export type Status = 'safe' | 'damaged' | 'unfinished' | 'readable' | 'leftover'
export type Verdict = 'clean' | 'torn_end' | 'damage_inside'
export type FormatName = 'sqlite-wal' | 'redis-aof' | 'jsonl' | 'afterwrite-log'

/** The file cannot be scanned at all. The message is written for the person who opened it. */
export class UnreadableFile extends Error {
  override name = 'UnreadableFile'
}

/** The smallest thing recovery keeps or drops whole: a transaction, command, line or record. */
export interface Unit {
  number: number
  start: number
  end: number
  /** The first byte count at which this unit could already be read whole. Usually `end`. */
  complete: number
  status: Status
  /** How many pages or commands are inside. */
  parts: number
  reason?: string
  details?: Record<string, unknown>
}

export type Segment = { status: Status; start: number; end: number; first: number; last: number }

export function unit(start: number, end: number, status: Status, more: Partial<Unit> = {}): Unit {
  return { number: 0, start, end, complete: end, status, parts: 1, ...more }
}

export class Scan {
  readonly format: FormatName
  readonly size: number
  readonly headerEnd: number
  readonly units: Unit[]
  readonly details: Record<string, number>

  constructor(format: FormatName, size: number, headerEnd: number, units: Unit[], details: Record<string, number> = {}) {
    this.format = format
    this.size = size
    this.headerEnd = headerEnd
    this.units = units
    this.details = details
    units.forEach((u, i) => { u.number = i + 1 })
  }

  /** The first unit that recovery could not accept. */
  get stop(): Unit | undefined {
    return this.units.find((u) => u.status !== 'safe' && u.status !== 'leftover')
  }

  /** Where the last good write ends. */
  get safeEnd(): number {
    const kept = this.count('safe')
    return kept ? this.units[kept - 1].end : this.headerEnd
  }

  get verdict(): Verdict {
    const stop = this.stop
    if (!stop) return 'clean'
    return stop.status === 'damaged' || this.count('readable') ? 'damage_inside' : 'torn_end'
  }

  count(status: Status): number {
    let n = 0
    for (const u of this.units) if (u.status === status) n++
    return n
  }

  /** Neighbouring units with the same status, joined, for drawing a map of the file. */
  segments(): Segment[] {
    const joined: Segment[] = []
    for (const u of this.units) {
      const last = joined.at(-1)
      if (last?.status === u.status) {
        last.end = u.end
        last.last = u.number
      } else {
        joined.push({ status: u.status, start: u.start, end: u.end, first: u.number, last: u.number })
      }
    }
    return joined
  }

  /** What recovery would keep if the file had been cut to `cut` bytes. Safe units always come first. */
  survivorsAt(cut: number): { kept: number; end: number } {
    let low = 0
    let high = this.count('safe')
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.units[middle].complete <= cut) low = middle + 1
      else high = middle
    }
    if (low) return { kept: low, end: Math.min(cut, this.units[low - 1].end) }
    return { kept: 0, end: cut >= this.headerEnd ? this.headerEnd : 0 }
  }
}

export interface Format {
  name: FormatName
  title: string
  /** What one unit is called, in the singular. */
  unitName: string
  extension: string
  looksLike(bytes: Uint8Array): boolean
  fileName: RegExp
  scan(bytes: Uint8Array): Scan
  /** A short description of what a unit holds. Made on request, because a file can hold millions. */
  label(bytes: Uint8Array, unit: Unit): string
  /** A new file that holds only the given units. */
  rebuild(bytes: Uint8Array, scan: Scan, keep: Unit[]): Uint8Array<ArrayBuffer>
}
