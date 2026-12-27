import type { Report } from '@afterwrite/engine'
import type { Case } from '../../worker/cases.ts'
import { bytes, day, Legend, number, Strip } from '../ui.tsx'

type AnyReport = Case['report'] | Report

export const stripLabel = ({ counts, unitName, size }: Pick<AnyReport, 'counts' | 'unitName' | 'size'>) =>
  `Map of the file, ${bytes(size)}: ${number(counts.safe)} ${unitName}s kept, ${number(counts.damaged + counts.unfinished)} damaged or unfinished, ${number(counts.readable)} readable after that.`

export function Facts({ report, fingerprint }: { report: AnyReport; fingerprint: string }) {
  const { stop, safeEnd, size, unitName } = report
  return (
    <dl className="facts">
      <div><dt>Last good write ends at byte</dt><dd className="big">{number(safeEnd)}</dd></div>
      {stop && <div><dt>Why it stops there</dt><dd>{stop.reason ?? `The next ${unitName} does not follow the one before it.`}</dd></div>}
      <div><dt>After that byte</dt><dd>{safeEnd === size ? 'Nothing' : bytes(size - safeEnd)}</dd></div>
      <div className="print"><dt>SHA-256 of the file</dt><dd><code>{fingerprint}</code></dd></div>
    </dl>
  )
}

/** A report that was saved earlier. It holds no part of the file itself. */
export function SavedReport({ saved }: { saved: Pick<Case, 'fileName' | 'fingerprint' | 'report' | 'savedAt'> }) {
  const { report } = saved
  return (
    <>
      <p className="over">{saved.fileName}, {report.title}, {bytes(report.size)}. Saved {day(saved.savedAt)}.</p>
      <h1>{report.headline}</h1>
      <Strip size={report.size} marks={report.segments} label={stripLabel(report)} />
      <Legend counts={report.counts} />
      <Facts report={report} fingerprint={saved.fingerprint} />
    </>
  )
}
