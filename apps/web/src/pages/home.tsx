import { useState } from 'react'
import { crashAt, Scan, type FormatName, type Unit } from '@afterwrite/engine'
import { Link } from 'wouter'
import example from '../home.json'
import proof from '../proof.json'
import { bytes, Code, CrashSlider, DropZone, number, useSite } from '../ui.tsx'

const scan = new Scan(example.format as FormatName, example.size, example.headerEnd, example.units.map((u) => ({ ...u, number: 0, parts: 1 }) as Unit))
const compared = proof.sqlite.cuts + proof.sqlite.changes + proof.redis.cuts + proof.redis.changes

function Example() {
  const [cut, setCut] = useState(example.size)
  const { kept, total, bytesDropped } = crashAt(scan, cut)
  const whole = cut === example.size
  return (
    <section className="example" aria-labelledby="example-title">
      <div className="wide">
        <h2 id="example-title">orders.db-wal, a SQLite log with one bad page</h2>
        <CrashSlider size={example.size} marks={scan.units} cut={cut} onCut={setCut}
          label="52 transactions are intact, transaction 53 is damaged, and 11 after it can still be read." />
        <div className="under-strip">
          <p aria-live="polite">
            {whole
              ? <><b>Transaction 53 is damaged.</b> SQLite would open this database with the first 52 transactions and say nothing about the 11 after them.</>
              : <><b>Crash after {bytes(cut)}:</b> {kept} of {total} transactions survive{bytesDropped ? `, and ${bytes(bytesDropped)} of a half-written one are dropped.` : '.'}</>}
          </p>
          <p className="hint">{whole ? 'Drag the orange line left to crash it earlier.' : <button type="button" className="quiet" onClick={() => setCut(example.size)}>Back to the whole file</button>}</p>
        </div>
        <Link href="/open?sample=orders.db-wal" className="more">Open this file in Afterwrite</Link>
      </div>
    </section>
  )
}

export function Home() {
  const site = useSite()
  return (
    <>
      <section className="hero wide">
        <div>
          <h1>Your program died while writing. See what the file still holds.</h1>
          <p>Afterwrite opens the log a crash leaves behind, shows the exact byte where the last good write ends and why, and saves a clean copy. It reads SQLite, Redis and JSON Lines files.</p>
        </div>
        <DropZone />
      </section>
      <Example />

      <section className="wide split">
        <div>
          <h2>What it does</h2>
          <ul className="does">
            <li>Finds the last good write by the same rules the program that wrote the file would use when it restarts.</li>
            <li>Tells an unfinished write, which is normal after a crash, from damage in the middle, which is not.</li>
            <li>Shows what is still readable after the damage. For a SQLite database, it lists the rows you would gain or lose by keeping it.</li>
            <li>Puts a SQLite log back into its database, then checks the result with SQLite itself.</li>
            <li>Cuts your log at hundreds of points and runs your own program on each piece, so you know it restarts.</li>
          </ul>
        </div>
        <div>
          <h2>What it can’t do</h2>
          <ul className="doesnt">
            <li>Bring back data that never reached the disk. If it isn’t in the file, it is gone.</li>
            <li>Repair the damaged record itself. It keeps what is whole and leaves out what isn’t.</li>
            <li>Read a SQLite database file on its own, a Redis RDB snapshot, or logs from Postgres and MySQL.</li>
            <li>Notice a line of JSON that was changed but is still valid JSON. That format carries no checksum.</li>
          </ul>
        </div>
      </section>

      <section className="wide">
        <h2>Four kinds of file</h2>
        <div className="scroll" tabIndex={0} role="region" aria-label="Kinds of file">
          <table>
            <thead><tr><th>File</th><th>Often called</th><th>Kept or dropped as a whole</th><th>Example</th></tr></thead>
            <tbody>
              <tr><th>SQLite write-ahead log</th><td><code>app.db-wal</code></td><td>A transaction</td><td><Link href="/open?sample=orders.db-wal">Shop orders</Link></td></tr>
              <tr><th>Redis append-only file</th><td><code>appendonly.aof</code></td><td>A command, or everything from MULTI to EXEC</td><td><Link href="/open?sample=jobs.aof">Job queue</Link></td></tr>
              <tr><th>JSON Lines</th><td><code>train.jsonl</code></td><td>A line</td><td><Link href="/open?sample=training.jsonl">Training run</Link></td></tr>
              <tr><th>Afterwrite log</th><td><code>payments.awlog</code></td><td>A record</td><td><Link href="/open?sample=payments.awlog">Payments</Link></td></tr>
            </tbody>
          </table>
        </div>
        <p>The last one is our own. If you need a log for a Node program, <Link href="/docs/library">the library</Link> writes one that says a record is saved only after the disk has said so.</p>
      </section>

      <section className="wide split">
        <div>
          <h2>Checked against the real thing</h2>
          <p>We cut and changed SQLite and Redis files one byte at a time, {number(compared)} versions in all, and compared every answer with SQLite and with Redis’ own checker. They disagreed <b>{proof.sqlite.differences + proof.redis.differences}</b> times.</p>
          <p>We also killed a program using the Afterwrite log {proof.killed.rounds} times while it was writing. Of the {number(proof.killed.confirmed)} records it had confirmed, <b>{proof.killed.lost}</b> were missing afterwards.</p>
          <Link href="/docs/testing" className="more">How this was measured</Link>
        </div>
        <div>
          <h2>In your terminal or your assistant</h2>
          <Code title="Needs Node 22.18 or newer">{`npx ${site}/afterwrite.tgz inspect app.db-wal`}</Code>
          <p>The command line version has no upload, no account and no 512 MB limit. It also runs as an MCP server, so an AI assistant can look at a broken log with you. There is a <Link href="/docs/api">web API</Link> for everything else.</p>
        </div>
      </section>
    </>
  )
}
