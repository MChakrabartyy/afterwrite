import { plural } from './bytes.ts'
import type { FormatName, Scan, Segment, Status, Unit, Verdict } from './model.ts'
import { formatOf } from './index.ts'

const MOST_SEGMENTS = 500

export interface Report {
  format: FormatName
  title: string
  unitName: string
  size: number
  verdict: Verdict
  headline: string
  /** The byte where the last good write ends. */
  safeEnd: number
  counts: Record<Status, number>
  /** The first problem. `label` quotes the file, so leave it out of anything that is stored. */
  stop?: Omit<Unit, 'complete'> & { label: string }
  segments: Segment[]
  segmentsLeftOut: number
  details: Record<string, number>
}

const capital = (word: string) => word[0].toUpperCase() + word.slice(1)

export function headline(scan: Scan): string {
  const { unitName } = formatOf(scan.format)
  const safe = scan.count('safe')
  const stop = scan.stop
  if (!stop) {
    if (!safe) return `Nothing is missing. This file holds no ${unitName}s yet.`
    return `Nothing is missing. ${safe === 1 ? `The 1 ${unitName}` : `All ${plural(safe, unitName)}`} in this file ${safe === 1 ? 'is' : 'are'} intact.`
  }
  const before = safe ? `The ${plural(safe, unitName)} before it ${safe === 1 ? 'is' : 'are'} intact` : 'Nothing comes before it'
  if (scan.verdict === 'torn_end') return `The last write never finished. ${before}.`
  const what = stop.status === 'damaged' ? 'is damaged' : stop.status === 'unfinished' ? 'never finished' : 'does not follow the one before it'
  const readable = scan.count('readable')
  const after = readable ? `, and ${plural(readable, unitName)} after it can still be read` : ''
  return `${capital(unitName)} ${stop.number.toLocaleString('en')} ${what}. ${before}${after}.`
}

export function report(bytes: Uint8Array, scan: Scan): Report {
  const format = formatOf(scan.format)
  const segments = scan.segments()
  const stop = scan.stop
  return {
    format: scan.format,
    title: format.title,
    unitName: format.unitName,
    size: scan.size,
    verdict: scan.verdict,
    headline: headline(scan),
    safeEnd: scan.safeEnd,
    counts: {
      safe: scan.count('safe'), damaged: scan.count('damaged'), unfinished: scan.count('unfinished'),
      readable: scan.count('readable'), leftover: scan.count('leftover'),
    },
    stop: stop && {
      number: stop.number, start: stop.start, end: stop.end, status: stop.status, parts: stop.parts,
      reason: stop.reason, label: format.label(bytes, stop), ...(stop.details && { details: stop.details }),
    },
    segments: segments.slice(0, MOST_SEGMENTS),
    segmentsLeftOut: Math.max(0, segments.length - MOST_SEGMENTS),
    details: scan.details,
  }
}

export interface CrashPoint { cut: number; kept: number; total: number; bytesDropped: number }

/** What recovery would keep if only the first `cut` bytes had reached the disk. */
export function crashAt(scan: Scan, cut: number): CrashPoint {
  const at = Math.max(0, Math.min(Math.floor(cut), scan.size))
  const { kept, end } = scan.survivorsAt(at)
  return { cut: at, kept, total: scan.count('safe'), bytesDropped: at - end }
}

/** The cuts where one more unit survives, thinned out evenly when there are more than `most`. */
export function crashSteps(scan: Scan, most = 40): { cut: number; kept: number }[] {
  const safe = scan.units.slice(0, scan.count('safe'))
  const every = Math.max(1, Math.ceil(safe.length / most))
  return safe.filter((_, i) => (i + 1) % every === 0 || i === safe.length - 1).map((u) => ({ cut: u.complete, kept: u.number }))
}
