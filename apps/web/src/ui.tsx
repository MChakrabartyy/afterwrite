import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import type { Report, Status } from '@afterwrite/engine'
import { useLocation } from 'wouter'
import { openFile } from './engine.ts'

export const number = (n: number) => n.toLocaleString('en')
export const bytes = (n: number) => n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1000).toFixed(1)} KB` : `${(n / 1e6).toFixed(1)} MB`
export const day = (time: string | number) => new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

export const STATUS: Record<Status, string> = {
  safe: 'Kept', damaged: 'Damaged', unfinished: 'Unfinished', readable: 'Readable after the stop', leftover: 'Left from earlier use',
}
const SHAPE: Record<Status, [y: number, height: number]> = {
  safe: [14, 56], damaged: [2, 80], unfinished: [2, 80], readable: [34, 36], leftover: [58, 12],
}

type Mark = { start: number; end: number; status: Status }

/** The file from its first byte to its last. Height and colour both say what happened to each part. */
export function Strip({ size, marks, cut, label }: { size: number; marks: Mark[]; cut?: number; label: string }) {
  const at = (n: number) => `${(100 * n) / size}%`
  const headerEnd = marks[0]?.start ?? 0
  return (
    <svg className={marks.length > 150 ? 'strip dense' : 'strip'} role="img" aria-label={label} width="100%" height="84">
      <rect className="track" x="0" y="69" width="100%" height="1" />
      {headerEnd > 0 && <rect className="leftover" x="0" y="58" width={at(headerEnd)} height="12" />}
      {marks.map((m) => (
        <rect key={m.start} className={m.status} x={at(m.start)} y={SHAPE[m.status][0]} width={at(m.end - m.start)} height={SHAPE[m.status][1]} />
      ))}
      {cut !== undefined && <rect className="never" x={at(cut)} y="0" width={at(size - cut)} height="84" />}
    </svg>
  )
}

export function Legend({ counts }: { counts: Report['counts'] }) {
  return (
    <ul className="legend">
      {(Object.keys(STATUS) as Status[]).filter((s) => counts[s]).map((s) => (
        <li key={s}><i className={s} aria-hidden="true" />{STATUS[s]} <b>{number(counts[s])}</b></li>
      ))}
    </ul>
  )
}

/** A strip with a crash point that can be dragged, or moved with the arrow keys. */
export function CrashSlider({ size, marks, cut, onCut, label }: { size: number; marks: Mark[]; cut: number; onCut: (cut: number) => void; label: string }) {
  return (
    <div className="crash">
      <Strip size={size} marks={marks} cut={cut} label={label} />
      <input type="range" min={0} max={size} step={Math.max(1, Math.round(size / 2000))} value={cut} aria-label="Crash after this many bytes"
        aria-valuetext={`${number(cut)} of ${number(size)} bytes written`} onChange={(e) => onCut(Number(e.target.value))} />
    </div>
  )
}

export function DropZone() {
  const [, go] = useLocation()
  const [over, setOver] = useState(false)
  const id = useId()
  const take = (file?: File) => {
    if (!file) return
    void openFile(file)
    go('/open')
  }
  return (
    <div className={over ? 'drop over' : 'drop'}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}>
      <input id={id} type="file" className="hidden-input" onChange={(e) => { take(e.target.files?.[0]); e.target.value = '' }} />
      <label htmlFor={id} className="button">Choose a log file</label>
      <p>or drop one here. It is read on this device and never uploaded.</p>
    </div>
  )
}

export function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return <button type="button" className="quiet" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy'}</button>
}

export function Code({ children, title }: { children: string; title?: string }) {
  return (
    <figure className="code">
      <figcaption>{title}<Copy text={children} /></figcaption>
      <pre tabIndex={0}><code>{children}</code></pre>
    </figure>
  )
}

export function Notice({ children, problem }: { children: ReactNode; problem?: boolean }) {
  return <div className={problem ? 'notice problem' : 'notice'} role={problem ? 'alert' : 'status'}>{children}</div>
}

/** A form that shows what went wrong and cannot be sent twice. */
export function Form({ onSubmit, action, done, children, className }: { onSubmit: (data: FormData) => Promise<void>; action: string; done?: string; children?: ReactNode; className?: string }) {
  const [state, setState] = useState<{ busy?: boolean; error?: string; done?: boolean }>({})
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setState({ busy: true })
    try {
      await onSubmit(data)
      if (mounted.current) setState({ done: true })
    } catch (error) {
      if (mounted.current) setState({ error: (error as Error).message })
    }
  }
  return (
    <form onSubmit={submit} className={className}>
      {children}
      <button className="button" disabled={state.busy}>{state.busy ? 'Working…' : action}</button>
      {done && state.done && <Notice>{done}</Notice>}
      {state.error && <Notice problem>{state.error}</Notice>}
    </form>
  )
}

const never = () => () => {}
/** The address of this site, so that commands on the page can be copied as they are. */
export const useSite = () => useSyncExternalStore(never, () => location.origin, () => 'https://this-site')
