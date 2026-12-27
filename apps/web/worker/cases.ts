import type { Report } from '@afterwrite/engine'
import { z } from 'zod'

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const status = z.enum(['safe', 'damaged', 'unfinished', 'readable', 'leftover'])

/** What the website may save. Anything else in the request is dropped, above all quotes from the file. */
const SavedReport = z.object({
  format: z.enum(['sqlite-wal', 'redis-aof', 'jsonl', 'afterwrite-log']),
  title: z.string().max(60),
  unitName: z.string().max(20),
  size: count,
  verdict: z.enum(['clean', 'torn_end', 'damage_inside']),
  headline: z.string().max(300),
  safeEnd: count,
  counts: z.object({ safe: count, damaged: count, unfinished: count, readable: count, leftover: count }),
  stop: z.object({ number: count, start: count, end: count, status, parts: count, reason: z.string().max(300).optional() }).optional(),
  segments: z.array(z.object({ status, start: count, end: count, first: count, last: count })).max(150),
  segmentsLeftOut: count,
})
export type SavedReport = z.infer<typeof SavedReport>

const fileName = z.string().trim().min(1).max(200)
export const NewCase = z.object({ fileName, fingerprint: z.string().regex(/^[0-9a-f]{64}$/), report: SavedReport, note: z.string().max(2000).default('') })
export const CaseChange = z.object({ fileName, note: z.string().max(2000), shared: z.boolean() }).partial()

/** Prepare a full report for saving. The website and the tests use the same step. */
export function forSaving(report: Report): SavedReport {
  const { segments, segmentsLeftOut } = report
  return SavedReport.parse({
    ...report, segments: segments.slice(0, 150), segmentsLeftOut: segmentsLeftOut + Math.max(0, segments.length - 150),
  })
}

export interface CaseRow {
  id: string
  file_name: string
  size: number
  fingerprint: string
  report: string
  note: string
  share_token: string | null
  created_at: number
}

export const showCase = (row: CaseRow) => ({
  id: row.id, fileName: row.file_name, size: row.size, fingerprint: row.fingerprint, report: JSON.parse(row.report) as SavedReport,
  note: row.note, shareToken: row.share_token, savedAt: new Date(row.created_at).toISOString(),
})
export type Case = ReturnType<typeof showCase>
