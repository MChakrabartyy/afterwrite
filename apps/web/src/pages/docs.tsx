import type { ReactNode } from 'react'
import type { Status } from '@afterwrite/engine'
import { Link, useLocation } from 'wouter'
import { LIMITS } from '../../worker/limits.ts'
import proof from '../proof.json'
import { Code, number, Staircase, useSite } from '../ui.tsx'
import { SampleStrip } from './sample-files.tsx'

const PAGES = [
  ['/docs', 'How it works'], ['/docs/command-line', 'Command line'], ['/docs/library', 'Log library'],
  ['/docs/api', 'Web API'], ['/docs/mcp', 'MCP server'], ['/docs/testing', 'How it is tested'],
] as const

function Doc({ children }: { children: ReactNode }) {
  const [path] = useLocation()
  return (
    <div className="wide doc">
      <nav aria-label="Documentation"><ul>{PAGES.map(([to, name]) => <li key={to}><Link href={to} aria-current={path === to ? 'page' : undefined}>{name}</Link></li>)}</ul></nav>
      <article>{children}</article>
    </div>
  )
}

const Key = ({ status, children }: { status: Status; children: string }) => <dt><i className={status} aria-hidden="true" />{children}</dt>

export const DocsFiles = () => (
  <Doc>
    <h1>It reads the file the way its own program would, then keeps going</h1>
    <figure className="picture">
      <SampleStrip file="orders.db-wal" label="A SQLite log: 52 transactions kept, one damaged, and 11 readable after it." />
      <figcaption>Every block is one transaction, drawn at its real size.</figcaption>
    </figure>
    <p>Afterwrite walks from the first byte, accepts each write that is whole, and stops at the first one that isn’t. The program that wrote the file would keep everything before that point when it restarts. Then Afterwrite reads on, and reports what is still whole after the stop.</p>
    <dl className="states">
      <div><Key status="safe">Kept</Key><dd>Whole, and before the stop. The program would keep it too.</dd></div>
      <div><Key status="unfinished">Unfinished</Key><dd>The start of a write that never completed. Normal after a crash, and no sign of a bad disk.</dd></div>
      <div><Key status="damaged">Damaged</Key><dd>All there, but not what was written. A crash alone rarely does this in the middle of a file, so check the disk.</dd></div>
      <div><Key status="readable">Readable after the stop</Key><dd>Whole, but the program would drop it, because something before it is missing.</dd></div>
      <div><Key status="leftover">Left from earlier use</Key><dd>Old pages that SQLite had not overwritten yet. Nothing was lost.</dd></div>
    </dl>
    <h2>SQLite write-ahead log</h2>
    <p>Every page in the log has a checksum that continues from the page before, and a transaction ends at a page marked as its last. SQLite stops at the first checksum that doesn’t match. Afterwrite does the same, then looks for the place where the chain picks up again.</p>
    <p>Copy both files, <code>app.db</code> and <code>app.db-wal</code>, before you open the database. When SQLite opens and closes it, it folds the log in and deletes it.</p>
    <h2>Redis append-only file</h2>
    <Link href="/open?sample=jobs.aof" className="picture" aria-label="Open the example jobs.aof"><SampleStrip file="jobs.aof" /></Link>
    <p>The file is a list of commands. Everything from MULTI to EXEC counts as one, because Redis drops a transaction whose EXEC is missing. Since Redis 7 the log is a folder of files. Open the one that ends in <code>.incr.aof</code>. A file that starts with an RDB snapshot can’t be read.</p>
    <h2>JSON Lines</h2>
    <Link href="/open?sample=training.jsonl" className="picture" aria-label="Open the example training.jsonl"><SampleStrip file="training.jsonl" /></Link>
    <p>Each line must be a complete JSON value. There is no checksum, so a changed line that is still valid JSON goes unnoticed. A last line without a line break is kept if it is complete.</p>
    <h2>Afterwrite log</h2>
    <Link href="/open?sample=payments.awlog" className="picture" aria-label="Open the example payments.awlog"><SampleStrip file="payments.awlog" /></Link>
    <p>Each record carries its length, its number and a CRC-32 of its contents, so a changed byte, a missing record and a cut-off end are told apart.</p>
  </Doc>
)

export function DocsCommandLine() {
  const site = useSite()
  return (
    <Doc>
      <h1>Command line</h1>
      <p>For servers, scripts and files too large for a browser tab. It needs Node 22.18 or newer and nothing else, and it makes no network requests of its own.</p>
      <Code title="Install">{`npm install --global ${site}/afterwrite.tgz`}</Code>
      <h2>See what survived</h2>
      <Code>{'afterwrite inspect orders.db-wal'}</Code>
      <Code title="It prints">{`orders.db-wal  SQLite write-ahead log, 333,296 bytes
█████████████████████████████████████████████████╳╳▒▒▒▒▒▒▒▒▒
Transaction 53 is damaged. The 52 transactions before it are intact, and 11 transactions after it can still be read.

  Last good write ends at byte 275,656
  Page 265 does not match its checksum.
  It holds: 5 pages`}</Code>
      <p>Add <code>--json</code> to use the answer in a script.</p>
      <h2>Save a clean copy</h2>
      <Code>{`afterwrite recover jobs.aof -o jobs.clean.aof
afterwrite recover orders.db-wal --database orders.db -o orders.recovered.db`}</Code>
      <p>The original is never changed and an existing file is never replaced. <code>--salvage</code> also keeps what is readable after the damage.</p>
      <h2>Test your own program</h2>
      <p>This cuts the log at up to a few hundred points, mostly around the end of each write, where mistakes hide. It runs your command on each piece and lists the cuts where it failed.</p>
      <Code>{'afterwrite crash-test payments.awlog -- node restart.js {}'}</Code>
      <p><code>{'{}'}</code> becomes the path of the cut file. A cut passes when your command exits with 0. For SQLite, the database is copied next to each cut log.</p>
      <h2>Exit codes</h2>
      <dl className="terms">
        <dt>0</dt><dd>Nothing is missing, or your program passed every cut.</dd>
        <dt>1</dt><dd>The end is unfinished, or your program failed at least one cut.</dd>
        <dt>2</dt><dd>There is damage inside the file.</dd>
        <dt>3</dt><dd>The command could not run, for example because the file doesn’t exist.</dd>
      </dl>
    </Doc>
  )
}

export function DocsLibrary() {
  const site = useSite()
  return (
    <Doc>
      <h1>Log library</h1>
      <p>An append-only log for Node programs that must not lose what they have confirmed. <code>append</code> returns after the disk has the record, not before.</p>
      <Code title="Install">{`npm install ${site}/afterwrite.tgz`}</Code>
      <Code title="payments.js">{`import { openLog } from 'afterwrite'

const log = openLog('payments.awlog')
if (log.recovered) {
  console.warn(\`Cut off \${log.recovered.bytes} bytes: \${log.recovered.reason}\`)
}

for (const record of log.records()) {
  replay(record.number, JSON.parse(new TextDecoder().decode(record.data)))
}

const number = log.append(JSON.stringify({ payment: 'pay_7001', cents: 1250 }))`}</Code>
      <h2>What it promises</h2>
      <ul>
        <li>A record whose number you received is still there after the program is killed.</li>
        <li>An unfinished last write is removed when the log opens, and saved beside it first.</li>
        <li>Damage in the middle is never repaired silently. Opening the log fails and tells you to inspect it.</li>
        <li>One program writes at a time. A second one gets an error, not a mixed-up file.</li>
      </ul>
      <h2>What it doesn’t</h2>
      <ul>
        <li>It is not fast for many tiny writes, because each one waits for the disk.</li>
        <li>It trusts the disk. A drive that claims to have saved data it only holds in memory can still lose it in a power cut.</li>
        <li>It keeps one copy. It doesn’t replace a backup.</li>
      </ul>
      <h2>Making it shorter</h2>
      <p><code>log.dropBefore(number)</code> forgets older records once you no longer need them. The rest keep their numbers. If the program dies halfway, you have the old file or the new one.</p>
    </Doc>
  )
}

const ROUTES = [
  ['POST /inspect', 'The report, as JSON. The same one the website shows.'],
  ['POST /recover', 'The clean copy. Add salvage=true to keep what is readable after the damage.'],
  ['POST /crash-test', 'What would survive if only the first bytes had been written. Add cut=1000 for one point.'],
  ['GET /formats', 'The kinds of file it reads, and the current limits. Needs no key.'],
  ['GET /cases', 'Your saved cases. Also GET, PATCH and DELETE /cases/{id}.'],
  ['GET /status', 'Whether the API is up, and how much of today’s allowance is left. Needs no key.'],
] as const

export function DocsApi() {
  const site = useSite()
  return (
    <Doc>
      <h1>Web API</h1>
      <p>Send a file, get the report or the clean copy back. Files are read in memory and not stored. Create a key in <Link href="/settings">Settings</Link>.</p>
      <Code title="Inspect a file">{`curl "${site}/api/v1/inspect?name=app.db-wal" \\
  -H "Authorization: Bearer $AFTERWRITE_KEY" \\
  --data-binary @app.db-wal`}</Code>
      <h2>Addresses</h2>
      <p>All of them start with <code>/api/v1</code>. The file is the body of the request, as it is. <code>name</code> helps to recognise the type, and <code>format</code> sets it.</p>
      <dl className="terms">{ROUTES.map(([route, what]) => <div key={route}><dt><code>{route}</code></dt><dd>{what}</dd></div>)}</dl>
      <h2>Limits</h2>
      <p>The API is free and runs on a fixed allowance, so it has firm limits. A file can be up to {LIMITS.fileBytes / 1024} KB. One account can have {LIMITS.readsPerAccount} files read a day, and everyone together {number(LIMITS.readsPerDay)}. For more, use the command line, which has no limits.</p>
      <h2>When something is wrong</h2>
      <Code title="Every error looks like this">{`{ "error": { "code": "too_large", "message": "That is more than 512 KB, …" } }`}</Code>
      <p>The status is 401 for a missing or wrong key, 413 for a file that is too large, 422 for a file it can’t read, and 429 when a limit is reached.</p>
    </Doc>
  )
}

export function DocsMcp() {
  const site = useSite()
  return (
    <Doc>
      <h1>MCP server</h1>
      <p>MCP lets an AI assistant use a tool directly. With this one, it can inspect a broken log, show you single records, try other crash points and save a clean copy.</p>
      <h2>On your own computer</h2>
      <p>The better choice for real files. It reads them from your disk and needs no account. What the assistant is shown goes to the company that runs it, so think before you open private data.</p>
      <Code title="Claude Code">{`claude mcp add afterwrite -- npx -y ${site}/afterwrite.tgz mcp`}</Code>
      <Code title="Other assistants, in their MCP settings file">{JSON.stringify({ mcpServers: { afterwrite: { command: 'npx', args: ['-y', `${site}/afterwrite.tgz`, 'mcp'] } } }, null, 2)}</Code>
      <h2>Hosted</h2>
      <p>For assistants that can’t run programs. It reads the examples from this site, and files up to {LIMITS.fileBytes / 1024} KB that the assistant sends. It needs a key from <Link href="/settings">Settings</Link> and shares the <Link href="/docs/api">API’s limits</Link>.</p>
      <Code title="Claude Code">{`claude mcp add --transport http afterwrite ${site}/mcp \\
  --header "Authorization: Bearer $AFTERWRITE_KEY"`}</Code>
      <h2>Tools</h2>
      <dl className="terms">
        <dt><code>inspect_log</code></dt><dd>Where the last good write ends, why, and what is readable after it.</dd>
        <dt><code>show_record</code></dt><dd>One transaction, command, line or record, with its first bytes.</dd>
        <dt><code>crash_test</code></dt><dd>What would survive a crash at another byte.</dd>
        <dt><code>recover_log</code></dt><dd>A clean copy. The original is never changed.</dd>
        <dt><code>list_formats</code></dt><dd>The kinds of file it can read.</dd>
      </dl>
      <p>Try asking: “Inspect the orders.db-wal sample and tell me what I would lose.”</p>
    </Doc>
  )
}

const FORMAT_NAMES: Record<string, string> = { 'sqlite-wal': 'SQLite log', 'redis-aof': 'Redis log', jsonl: 'JSON Lines', 'afterwrite-log': 'Afterwrite log' }
export const DocsTesting = () => (
  <Doc>
    <h1>A recovery tool that is wrong is worse than none</h1>
    <p>So wherever the original program can answer the same question, its answer is the test.</p>
    <h2>Every byte, compared</h2>
    <Staircase steps={proof.sqlite.steps} cuts={proof.sqlite.cuts} />
    <p>We make a small file with the real program. Then we cut it at every byte, and separately change every byte, and ask both sides what survives.</p>
    <div className="scroll" tabIndex={0} role="region" aria-label="Comparison results">
      <table>
        <thead><tr><th>File</th><th>Compared with</th><th>Cuts</th><th>Changed bytes</th><th>Different answers</th></tr></thead>
        <tbody>
          <tr><th>SQLite log</th><td>Rows SQLite returns</td><td>{number(proof.sqlite.cuts)}</td><td>{number(proof.sqlite.changes)}</td><td>{proof.sqlite.differences}</td></tr>
          <tr><th>Redis log</th><td>redis-check-aof</td><td>{number(proof.redis.cuts)}</td><td>{number(proof.redis.changes)}</td><td>{proof.redis.differences}</td></tr>
        </tbody>
      </table>
    </div>
    <p>JSON Lines has no reference program, so it is only checked against its own rules.</p>
    <h2>Killed while writing</h2>
    <p>A program appends to an Afterwrite log and prints each number it gets back. We kill it without warning, open the log again, and look for every number it printed. After {proof.killed.rounds} rounds and {number(proof.killed.confirmed)} confirmed records, {proof.killed.lost} were missing.</p>
    <p>This shows what happens when a program dies. It is not a power cut, which we have not tested.</p>
    <h2>Speed</h2>
    <p>Time to read an undamaged file that is already in memory, the middle of five runs, on {proof.machine}.</p>
    <div className="scroll" tabIndex={0} role="region" aria-label="Speed results">
      <table>
        <thead><tr><th>File</th><th>Size</th><th>Time</th></tr></thead>
        <tbody>{proof.timing.map((t) => <tr key={t.format}><th>{FORMAT_NAMES[t.format]}</th><td>{t.megabytes} MB</td><td>{t.milliseconds} ms</td></tr>)}</tbody>
      </table>
    </div>
    <p>Measured on {new Date(proof.measuredOn).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}. The <a href="https://github.com/MChakrabartyy/afterwrite/blob/main/apps/web/scripts/proof.ts">script that produces these numbers</a> is in the repository.</p>
  </Doc>
)
