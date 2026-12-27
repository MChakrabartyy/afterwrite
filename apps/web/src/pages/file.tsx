import { Fragment, useEffect, useState, type ReactNode } from 'react'
import type { CrashPoint, Status } from '@afterwrite/engine'
import { Link, useLocation, useSearch } from 'wouter'
import { api, useSignedIn, type Case } from '../api.ts'
import { ask, closeFile, download, fetchSample, openSample, useOpenFile, type OpenFile } from '../engine.ts'
import type { Comparison, DatabaseCheck, Row, TableDifference } from '../engine.worker.ts'
import { SAMPLES } from '../samples.ts'
import { bytes, CrashSlider, DropZone, Form, Legend, Notice, number, STATUS, Strip } from '../ui.tsx'
import { Facts, stripLabel } from './report.tsx'

const TABS = [['/open', 'Report'], ['/open/recover', 'Recover'], ['/open/crash-test', 'Crash test']] as const

/** Everything under /open works on the one file that is open in this tab. */
function FilePage({ children }: { children: (file: OpenFile) => ReactNode }) {
  const [path, go] = useLocation()
  const sample = new URLSearchParams(useSearch()).get('sample')
  const file = useOpenFile()
  const openName = file.state === 'none' ? undefined : file.name
  useEffect(() => {
    if (sample && openName !== sample) void openSample(sample)
    // Only when the address asks for another example, not when a different file is dropped here.
  }, [sample])

  if (file.state === 'ready') {
    const query = file.sample ? `?sample=${file.sample}` : ''
    return (
      <div className="wide">
        <div className="file-bar">
          <p><b>{file.name}</b> {file.report.title}, {bytes(file.report.size)}</p>
          <button type="button" className="quiet" onClick={() => { closeFile(); go('/open') }}>Close file</button>
        </div>
        <nav className="tabs" aria-label="This file">
          {TABS.map(([to, name]) => <Link key={to} href={to + query} aria-current={path === to ? 'page' : undefined}>{name}</Link>)}
        </nav>
        <Fragment key={file.fingerprint}>{children(file)}</Fragment>
      </div>
    )
  }
  if (file.state === 'reading') return <div className="wide"><Notice>Reading {file.name}…</Notice></div>
  return (
    <div className="wide">
      <h1>Open a log</h1>
      {file.state === 'failed' && <Notice problem><b>{file.name}</b> could not be opened. {file.message}</Notice>}
      <DropZone />
      <h2>Or try an example</h2>
      <p>Each was written by the real program, then damaged for this page the way a crash or a failing disk would.</p>
      <ul className="samples">
        {SAMPLES.map((s) => <li key={s.file}><Link href={`/open?sample=${s.file}`}><b>{s.file}</b><span>{s.story}</span></Link></li>)}
      </ul>
    </div>
  )
}

function Save({ file }: { file: OpenFile }) {
  const signedIn = useSignedIn()
  const [saved, setSaved] = useState<Case>()
  if (saved) return <Notice>Saved. <Link href={`/case?id=${saved.id}`}>Open the case</Link> to add a note or share it.</Notice>
  if (!signedIn) return <p><Link href="/start?next=/open">Create an account</Link> to save this report. It needs no email, and this file stays open while you do it.</p>
  return (
    <Form action="Save this report" onSubmit={async () => {
      const { forSaving } = await import('../../worker/cases.ts')
      setSaved(await api<Case>('POST', '/cases', { fileName: file.name, fingerprint: file.fingerprint, report: forSaving(file.report) }))
    }} />
  )
}

function Hex({ data, start }: { data: Uint8Array; start: number }) {
  const lines = []
  for (let at = 0; at < data.length; at += 16) {
    const row = Array.from(data.subarray(at, at + 16))
    lines.push(`${(start + at).toString(16).padStart(8, '0')}  ${row.map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${row.map((b) => (b > 31 && b < 127 ? String.fromCharCode(b) : '.')).join('')}`)
  }
  return <pre className="hex" tabIndex={0}>{lines.join('\n')}</pre>
}

function Detail({ row }: { row: Row }) {
  const [data, setData] = useState<Uint8Array>()
  useEffect(() => { void ask('unit', row.number).then((u) => setData(u.bytes)) }, [row.number])
  return (
    <>
      <p>{row.reason ?? `Bytes ${number(row.start)} to ${number(row.end)}.`}{data && row.end - row.start > data.length && ` The first ${data.length} of ${number(row.end - row.start)} bytes:`}</p>
      {data && <Hex data={data} start={row.start} />}
    </>
  )
}

const PAGE = 25
function Contents({ file }: { file: OpenFile }) {
  const { counts, unitName, stop } = file.report
  const first: Status | 'all' = stop ? stop.status : 'all'
  const [status, setStatus] = useState<Status | 'all'>(first)
  const [from, setFrom] = useState(0)
  const [found, setFound] = useState<{ total: number; rows: Row[] }>()
  const [chosen, setChosen] = useState<number | undefined>(stop?.number)
  useEffect(() => {
    let current = true
    void ask('rows', status, from, PAGE).then((r) => { if (current) setFound(r) })
    return () => { current = false }
  }, [status, from])
  const choices = (['all', ...Object.keys(STATUS)] as (Status | 'all')[]).filter((s) => s === 'all' || counts[s])
  return (
    <section>
      <h2>Every {unitName} in the file</h2>
      <div className="choices" role="group" aria-label="Show">
        {choices.map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => { setStatus(s); setFrom(0) }}>
            {s === 'all' ? 'All' : STATUS[s]}
          </button>
        ))}
      </div>
      <ol className="rows">
        {found?.rows.map((row) => (
          <li key={row.number} className={row.status}>
            <button type="button" aria-expanded={chosen === row.number} onClick={() => setChosen(chosen === row.number ? undefined : row.number)}>
              <span className="at">{number(row.number)}</span>
              <span className="what">{row.label}</span>
              <span className="state">{STATUS[row.status]}</span>
            </button>
            {chosen === row.number && <Detail row={row} />}
          </li>
        ))}
      </ol>
      {found && found.total > PAGE && (
        <div className="pager">
          <button type="button" className="quiet" disabled={!from} onClick={() => setFrom(from - PAGE)}>Previous</button>
          <span>{number(from + 1)} to {number(Math.min(from + PAGE, found.total))} of {number(found.total)}</span>
          <button type="button" className="quiet" disabled={from + PAGE >= found.total} onClick={() => setFrom(from + PAGE)}>Next</button>
        </div>
      )}
    </section>
  )
}

export const ReportPage = () => (
  <FilePage>
    {(file) => (
      <>
        <h1>{file.report.headline}</h1>
        <Strip size={file.report.size} marks={file.marks} label={stripLabel(file.report)} />
        <Legend counts={file.report.counts} />
        <Facts report={file.report} fingerprint={file.fingerprint} />
        <div className="actions">
          <Link href={`/open/recover${file.sample ? `?sample=${file.sample}` : ''}`} className="button">{file.report.verdict === 'clean' ? 'Save a copy' : 'Recover a clean copy'}</Link>
          <Save file={file} />
        </div>
        <Contents file={file} />
      </>
    )}
  </FilePage>
)

function Rows({ title, table, columns, rows, count }: { title: string; table: string; columns?: string[]; rows: string[][]; count: number }) {
  if (!count) return null
  return (
    <>
      <h3>{title}</h3>
      <div className="scroll" tabIndex={0} role="region" aria-label={`${table}: ${title}`}>
        <table className="data">
          <thead><tr>{columns?.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
          <tbody>{rows.map((cells, r) => <tr key={r}>{cells.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {count > rows.length && <p>The first {rows.length} of {number(count)}.</p>}
    </>
  )
}

function columnChange({ strictColumns: before, salvagedColumns: after }: TableDifference): string | undefined {
  if (!before) return 'This table only exists if you keep what comes after.'
  if (!after) return 'This table is gone if you keep what comes after.'
  return before.join('\0') === after.join('\0') ? undefined : `Keeping what comes after also changes the columns, from ${before.join(', ')} to ${after.join(', ')}.`
}

/** Shows what is at stake in the choice between the two copies, in the person's own rows. */
function Compare({ file, database }: { file: OpenFile; database: Blob }) {
  const [result, setResult] = useState<{ data?: Comparison; error?: string }>({})
  useEffect(() => {
    let current = true
    ask('compare', database).then((data) => { if (current) setResult({ data }) }, (e: Error) => { if (current) setResult({ error: e.message }) })
    return () => { current = false }
  }, [database])
  const { data, error } = result
  if (error) return <Notice problem>{error}</Notice>
  if (!data) return <Notice>Comparing the two copies…</Notice>
  if (!data.strict.healthy) return <Notice problem>Even the copy up to the last good write has a problem: {data.strict.message}. This may not be the database that {file.name} belongs to.</Notice>
  if (!data.salvaged.healthy) return <Notice problem>Keeping what comes after the damage would break this database: {data.salvaged.message}. Choose “Up to the last good write”.</Notice>
  const changed = data.tables.filter((t) => t.addedCount || t.removedCount || t.strict !== t.salvaged || columnChange(t))
  return (
    <section className="compare">
      <h2>What the choice changes</h2>
      {!changed.length && <p>Nothing. {data.tables.some((t) => t.added === undefined) ? 'Every table has the same number of rows in both copies. The largest are too big to compare row by row.' : 'Both copies hold exactly the same rows.'}</p>}
      {changed.map((t) => (
        <details key={t.name} open={changed.length < 4}>
          <summary><b>{t.name}</b> {number(t.strict)} rows up to the last good write, {number(t.salvaged)} with what comes after</summary>
          {columnChange(t) && <p>{columnChange(t)}</p>}
          {t.added
            ? <><Rows title="Only if you keep what comes after" table={t.name} columns={t.salvagedColumns} rows={t.added} count={t.addedCount!} /><Rows title="Only if you stop at the last good write" table={t.name} columns={t.strictColumns} rows={t.removed!} count={t.removedCount!} /></>
            : <p>This table is too large to compare row by row.</p>}
        </details>
      ))}
      <p>SQLite’s integrity check passes for both. It can’t tell whether a later change makes sense without the lost one, so look at the rows.</p>
    </section>
  )
}

const PUT_BACK: Record<string, string[]> = {
  database: ['Stop every program that uses the database.', 'Move the old database file away, together with its -wal and -shm files. Keep them until you are sure.', 'Give the recovered file the old name, then start your program.'],
  'sqlite-wal': ['Stop every program that uses the database.', 'Keep a copy of the old log and its database.', 'Give this file the old log’s name, next to the database. SQLite reads it the next time the database is opened.'],
  'redis-aof': ['Stop Redis.', 'Keep a copy of the old file.', 'Give this file the old name in the same folder, then start Redis.'],
  jsonl: ['Keep a copy of the old file.', 'Give this file the old name. Programs that add lines can carry on from its end.'],
  'afterwrite-log': ['Stop the program that writes the log, and keep a copy of the old file.', 'Give this file the old name, then start the program.'],
}

type Done = { kept: number; dropped: number; size: number; name: string; check?: DatabaseCheck }

function Recover({ file }: { file: OpenFile }) {
  const { counts, unitName, format } = file.report
  const [salvage, setSalvage] = useState(false)
  const [database, setDatabase] = useState<{ name: string; data: Blob }>()
  const [done, setDone] = useState<Done>()
  const sqlite = format === 'sqlite-wal'
  const change = <T,>(set: (value: T) => void) => (value: T) => { set(value); setDone(undefined) }
  return (
    <>
      <h1>Recover a clean copy</h1>
      <p>The new file holds only what is whole. {file.name} is not changed.</p>
      <Form action={database ? 'Save the recovered database' : 'Save the clean copy'} className="recover" onSubmit={async () => {
        const result = await ask('recover', salvage, database?.data)
        const [, stem, ending] = /^(.*?)(\.[^.]*)?$/.exec(database?.name ?? file.name)!
        const name = `${stem}.recovered${ending ?? ''}`
        download(result.bytes, name)
        setDone({ kept: result.kept, dropped: result.dropped, size: result.bytes.length, name, check: result.check })
      }}>
        <fieldset>
          <legend>How much to keep</legend>
          <label className="option">
            <input type="radio" name="keep" checked={!salvage} onChange={() => change(setSalvage)(false)} />
            <span><b>Up to the last good write</b> {number(counts.safe)} {unitName}s. This is what the program itself would keep.</span>
          </label>
          {counts.readable > 0 && (
            <label className="option">
              <input type="radio" name="keep" checked={salvage} onChange={() => change(setSalvage)(true)} />
              <span><b>Also what is readable after the damage</b> {number(counts.safe + counts.readable)} {unitName}s. Later {unitName}s may depend on the one that was lost, so check the result before you rely on it.</span>
            </label>
          )}
        </fieldset>
        {sqlite && (
          <fieldset>
            <legend>The database it belongs to</legend>
            <p>A SQLite log only holds changes. Add the database file that sat next to it, copied before SQLite opened it again, and you get a complete database back.</p>
            {database
              ? <p><b>{database.name}</b> <button type="button" className="quiet" onClick={() => change(setDatabase)(undefined)}>Remove</button></p>
              : (
                <p className="actions">
                  <label className="button second">Choose the database<input type="file" className="hidden-input" onChange={(e) => {
                    const data = e.target.files?.[0]
                    if (data) change(setDatabase)({ name: data.name, data })
                  }} /></label>
                  {file.sample === 'orders.db-wal' && <button type="button" className="quiet" onClick={async () => change(setDatabase)({ name: 'orders.db', data: await fetchSample('orders.db') })}>Use the example’s orders.db</button>}
                </p>
              )}
          </fieldset>
        )}
      </Form>
      {done && (
        <Notice problem={done.check && !done.check.healthy}>
          <p><b>{done.name}</b> is in your downloads. It holds {number(done.kept)} {unitName}s in {bytes(done.size)}. {done.dropped ? `${number(done.dropped)} ${done.dropped === 1 ? 'was' : 'were'} left out.` : 'Nothing was left out.'}</p>
          {done.check && (done.check.healthy
            ? <p>SQLite opened it and its integrity check passed. {done.check.tables.slice(0, 20).map((t) => `${t.name} has ${number(t.rows)} rows`).join(', ')}{done.check.tables.length > 20 && `, and ${done.check.tables.length - 20} more tables`}.</p>
            : <p>SQLite found a problem in it: {done.check.message}. {salvage ? 'Try again with only what comes before the last good write.' : 'The database file may be damaged too, or may not be the one this log belongs to.'}</p>)}
        </Notice>
      )}
      {done && done.check?.healthy !== false && (
        <><h2>Put it back</h2><ol>{PUT_BACK[done.check ? 'database' : format].map((step) => <li key={step}>{step}</li>)}</ol></>
      )}
      {database && counts.readable > 0 && <Compare key={database.name + database.data.size} file={file} database={database.data} />}
    </>
  )
}
export const RecoverPage = () => <FilePage>{(file) => <Recover file={file} />}</FilePage>

function Crash({ file }: { file: OpenFile }) {
  const { report, marks } = file
  const [cut, setCut] = useState(report.size)
  const [point, setPoint] = useState<CrashPoint>()
  useEffect(() => {
    let current = true
    void ask('crash', cut).then((p) => { if (current) setPoint(p) })
    return () => { current = false }
  }, [cut])
  return (
    <>
      <h1>What if it had crashed earlier?</h1>
      <p>Drag the line. Everything to its right never reached the disk.</p>
      <CrashSlider size={report.size} marks={marks} cut={cut} onCut={setCut} label={stripLabel(report)} />
      <p className="actions">
        <button type="button" className="button second" disabled={cut === 0} onClick={async () => setCut(await ask('step', cut, -1))}>One {report.unitName} fewer</button>
        <button type="button" className="button second" disabled={cut === report.size} onClick={async () => setCut(await ask('step', cut, 1))}>One {report.unitName} more</button>
      </p>
      <Form action="Go to this byte" className="inline" onSubmit={async (data) => setCut(Math.min(report.size, Math.max(0, Number(data.get('cut')) || 0)))}>
        <label>Crash after byte <input key={cut} name="cut" type="number" min={0} max={report.size} defaultValue={cut} inputMode="numeric" /></label>
      </Form>
      {point && (
        <p className="result" aria-live="polite">
          <b>{number(point.kept)} of {number(point.total)}</b> {report.unitName}s survive. {point.bytesDropped ? `${number(point.bytesDropped)} bytes after them would be dropped.` : 'No bytes would be dropped.'}
        </p>
      )}
      <p>To test your own program against these cuts, use <Link href="/docs/command-line">crash-test on the command line</Link>.</p>
    </>
  )
}
export const CrashPage = () => <FilePage>{(file) => <Crash file={file} />}</FilePage>
