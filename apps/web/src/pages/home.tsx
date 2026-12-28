import { useState } from 'react'
import { crashAt, Scan, type FormatName, type Unit } from '@afterwrite/engine'
import { Link } from 'wouter'
import example from '../home.json'
import proof from '../proof.json'
import { bytes, CrashSlider, DropZone, number, Staircase } from '../ui.tsx'
import { SampleFiles } from './sample-files.tsx'

type Order = [id: number, customer: string, item: string, quantity: number, cents: number]

const scan = new Scan(example.format as FormatName, example.size, example.headerEnd, example.units.map((u) => ({ ...u, number: 0, parts: 1 }) as Unit))
const { before, counts } = example.orders
const rows = example.orders.rows as Order[]
const newest = rows.at(-1)![0]
const firstRow = rows[0][0]
const stop = example.units.findIndex((u) => u.status !== 'safe')
const compared = proof.sqlite.cuts + proof.sqlite.changes + proof.redis.cuts + proof.redis.changes
const differences = proof.sqlite.differences + proof.redis.differences

const LINES = 8
const SHARED = 3
const money = (cents: number) => `$${(cents / 100).toLocaleString('en')}`

/** The newest orders in one copy of the database. Both copies start at the same order, so a missing one leaves a gap. */
function Ledger({ title, note, total, from, hidden, last }: { title: string; note: string; total: number; from: number; hidden: number; last: number }) {
  const shown = rows.filter(([id]) => id >= from && id < from + LINES && id <= total)
  return (
    <section className="ledger" aria-label={title}>
      <h2>{title}</h2>
      <p className="total"><b>{number(total)}</b> orders</p>
      <table>
        <thead className="unseen"><tr><th>Order</th><th>Customer</th><th>Item</th><th>Price</th></tr></thead>
        <tbody>
          {shown.map(([id, customer, item, quantity, cents]) => (
            <tr key={id} className={id > last ? 'found' : undefined}><td>{id}</td><td>{customer}</td><td>{quantity} × {item}</td><td>{money(cents)}</td></tr>
          ))}
        </tbody>
      </table>
      {hidden > 0 && <p className="gap">{number(hidden)} orders are not here</p>}
      <p className="ledger-note">{note}</p>
    </section>
  )
}

function Hero() {
  const [cut, setCut] = useState(example.size)
  const { kept, bytesDropped } = crashAt(scan, cut)
  const written = example.units.filter((u) => u.end <= cut).length
  const sqlite = kept ? counts[kept - 1] : before
  const found = written ? counts[written - 1] : before
  const missing = found - sqlite
  const from = Math.max(firstRow, missing ? sqlite - SHARED + 1 : sqlite - LINES + 1)
  const whole = cut === example.size
  const later = Math.max(0, written - stop - 1)
  return (
    <>
      <section className="hero">
        <div className="wide">
          <h1>SQLite says this database is fine. <span>{newest - counts[stop - 1]} orders are missing.</span></h1>
          <div className="hero-line">
            <p>Afterwrite opens the log a crash left behind, shows what was skipped, and saves a clean copy.</p>
            <DropZone />
          </div>
        </div>
        <CrashSlider tall size={example.size} marks={scan.units} cut={cut} onCut={setCut}
          label={`The log orders.db-wal from its first byte to its last. ${stop} transactions are intact, transaction ${stop + 1} is damaged, and ${example.units.length - stop - 1} after it can still be read.`} />
        <div className="wide strip-words">
          <p aria-live="polite">
            {whole
              ? <><b>orders.db-wal, 64 transactions.</b> Transaction {stop + 1} has a damaged page, so SQLite stops there.</>
              : <><b>Crash after {bytes(cut)}.</b> SQLite keeps {kept} {kept === 1 ? 'transaction' : 'transactions'}{later ? ` and skips ${later} that can still be read` : bytesDropped ? ` and drops ${bytes(bytesDropped)} of a half-written one` : ''}.</>}
          </p>
          <p>{whole ? 'Drag the line to crash it earlier' : <button type="button" className="quiet" onClick={() => setCut(example.size)}>Back to the whole file</button>}</p>
        </div>
      </section>
      <div className="wide ledgers">
        <Ledger title="What SQLite opens" total={sqlite} from={from} last={sqlite} hidden={missing} note="Its own integrity check answers “ok”." />
        <Ledger title="What the file still holds" total={found} from={from} last={sqlite} hidden={0}
          note={missing ? `${missing} more orders, worth ${money(rows.filter(([id]) => id > sqlite && id <= found).reduce((sum, r) => sum + r[4], 0))}.` : 'The same orders. This crash lost nothing that was saved.'} />
      </div>
      <p className="wide after-ledgers"><Link href="/open/recover?sample=orders.db-wal" className="button">Recover this database</Link> <span>It is a sample shop, written by SQLite and then damaged for this page.</span></p>
    </>
  )
}

const Proof = () => (
  <section className="proof">
    <div className="wide">
      <h2>{differences ? `${number(differences)} different answers` : 'The same answer'} on {number(compared)} damaged files</h2>
      <Staircase steps={proof.sqlite.steps} cuts={proof.sqlite.cuts} />
      <p>We cut SQLite and Redis files at every byte, then changed every byte, and asked SQLite and Redis’ own checker what they would keep. <Link href="/docs/testing">How we tested</Link></p>
      <h2>{number(proof.killed.confirmed)} saved records, {proof.killed.lost} lost</h2>
      <p>We killed a program {proof.killed.rounds} times while it wrote to <Link href="/docs/library">our own log library</Link>, then counted what was left.</p>
    </div>
  </section>
)

const Files = () => (
  <section className="wide files">
    <h2>Four files that didn’t end well</h2>
    <SampleFiles />
  </section>
)

const Terminal = () => (
  <section className="terminal">
    <div className="wide">
      <div>
        <h2>On the server where it broke</h2>
        <p>The command line has no 512 MB limit. It can also cut your log at hundreds of points and start your own program on each piece.</p>
        <p className="actions"><Link href="/docs/command-line">Install the command line</Link><Link href="/docs/mcp">Connect an assistant</Link><Link href="/docs/api">Use the web API</Link></p>
      </div>
      <pre tabIndex={0} aria-label="Example of the command line"><code><b>$ afterwrite inspect orders.db-wal</b>{`\n${example.terminal}`}</code></pre>
    </div>
  </section>
)

export const Home = () => (
  <>
    <Hero />
    <Proof />
    <Files />
    <Terminal />
    <section className="wide own-file">
      <h2>Open the log you are worried about</h2>
      <DropZone />
      <p>It can’t bring back data that never reached the disk. <Link href="/limits">See what else it can’t do</Link></p>
    </section>
  </>
)
