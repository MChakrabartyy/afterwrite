// Measures every number that the website shows, and writes them to src/proof.json.
// Needs redis-server and redis-check-aof. Run: npm run proof -w @afterwrite/web
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect, UnreadableFile, type FormatName } from '@afterwrite/engine'
import { encodeHeader, encodeRecord } from '../../../packages/engine/src/formats/awlog.ts'
import { redisCheckedEnd, redisLog, scratch, sqliteFiles, sqliteRows } from '../../../packages/engine/test/fixtures.ts'
import { openLog } from '../../../packages/afterwrite/src/log.ts'

const text = new TextEncoder()
const safeEnd = (bytes: Uint8Array, format: FormatName) => {
  try {
    const scan = inspect(bytes, { format })
    return { end: scan.safeEnd, kept: scan.count('safe') }
  } catch (error) {
    if (error instanceof UnreadableFile) return { end: 0, kept: 0 }
    throw error
  }
}
const flipped = (bytes: Uint8Array, at: number) => {
  const copy = bytes.slice()
  copy[at] ^= 0x41
  return copy
}

function compareSqlite() {
  const { database, log } = sqliteFiles()
  const dir = scratch()
  // The first transaction makes the table, so SQLite shows one row fewer than there are transactions.
  const agrees = (bytes: Uint8Array) => safeEnd(bytes, 'sqlite-wal').kept - 1 === sqliteRows(dir, database, new Uint8Array(bytes))
  let [cuts, changes, differences] = [0, 0, 0]
  // Where each program's answer changes as the file gets longer, for the drawing on the first page.
  const steps: Record<'sqlite' | 'afterwrite', [bytes: number, rows: number][]> = { sqlite: [], afterwrite: [] }
  const note = (who: keyof typeof steps, cut: number, rows: number) => { if (steps[who].at(-1)?.[1] !== rows) steps[who].push([cut, rows]) }
  for (let cut = 0; cut <= log.length; cut++, cuts++) {
    const part = log.slice(0, cut)
    // Without a whole first transaction there is no table, which SQLite reports as -1 rows.
    const [ours, theirs] = [safeEnd(part, 'sqlite-wal').kept - 1, sqliteRows(dir, database, new Uint8Array(part))]
    note('afterwrite', cut, ours)
    note('sqlite', cut, theirs)
    if (ours !== theirs) differences++
  }
  for (let at = 0; at < log.length; at++, changes++) if (!agrees(flipped(log, at))) differences++
  return { cuts, changes, differences, steps }
}

async function compareRedis() {
  const log = await redisLog([['SET', 'a', '1'], ['MULTI'], ['INCR', 'a'], ['RPUSH', 'list', 'x', 'yy'], ['EXEC'], ['SET', 'name', 'Hana'], ['DEL', 'a']])
  const dir = scratch()
  let [cuts, changes, differences] = [0, 0, 0]
  const work: { bytes: Uint8Array; kind: 'cut' | 'change' }[] = []
  for (let cut = 1; cut <= log.length; cut++) work.push({ bytes: log.slice(0, cut), kind: 'cut' })
  for (let at = 0; at < log.length; at++) work.push({ bytes: flipped(log, at), kind: 'change' })
  const lanes = Array.from({ length: 4 }, async (_, lane) => {
    for (let next = work.pop(); next; next = work.pop()) {
      if (next.kind === 'cut') cuts++
      else changes++
      if (safeEnd(next.bytes, 'redis-aof').end !== await redisCheckedEnd(dir, next.bytes, lane)) differences++
    }
  })
  await Promise.all(lanes)
  return { cuts, changes, differences }
}

async function killWriters(rounds: number) {
  let [confirmed, lost] = [0, 0]
  for (let round = 0; round < rounds; round++) {
    const path = join(mkdtempSync(join(tmpdir(), 'afterwrite-')), 'orders.awlog')
    const child = spawn(process.execPath, [join(import.meta.dirname, '../../../packages/afterwrite/test/writer.ts'), path])
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    await new Promise<void>((resolve) => child.stdout.once('data', () => setTimeout(resolve, 5 + (round * 37) % 150)))
    child.kill('SIGKILL')
    await new Promise((resolve) => child.once('close', resolve))
    const told = output.split('\n').slice(0, -1).length
    const log = openLog(path)
    const found = Array.from(log.records()).length
    log.close()
    confirmed += told
    lost += Math.max(0, told - found)
  }
  return { rounds, confirmed, lost }
}

function timing() {
  const sample = (name: string) => new Uint8Array(readFileSync(join(import.meta.dirname, '../public/samples', name)))
  const repeat = (part: Uint8Array, size: number) => {
    const times = Math.ceil(size / part.length)
    const out = new Uint8Array(part.length * times)
    for (let i = 0; i < times; i++) out.set(part, i * part.length)
    return out
  }
  const size = 50_000_000
  const commands = inspect(sample('jobs.aof'), { format: 'redis-aof' })
  const lines = inspect(sample('training.jsonl'), { format: 'jsonl' })
  const records = [encodeHeader(1n)]
  for (let n = 1n, total = 0; total < size; n++) {
    const record = encodeRecord(n, text.encode(JSON.stringify({ payment: `pay_${n}`, cents: 1250, currency: 'EUR', state: 'captured' })))
    records.push(record)
    total += record.length
  }
  const files: [FormatName, Uint8Array][] = [
    ['sqlite-wal', new Uint8Array(sqliteFiles({ inserts: 24_000 }).log)],
    ['redis-aof', repeat(sample('jobs.aof').slice(0, commands.safeEnd), size)],
    ['jsonl', repeat(sample('training.jsonl').slice(0, lines.safeEnd), size)],
    ['afterwrite-log', new Uint8Array(Buffer.concat(records))],
  ]
  return files.map(([format, bytes]) => {
    const runs = Array.from({ length: 5 }, () => {
      const start = performance.now()
      if (inspect(bytes, { format }).verdict !== 'clean') throw new Error(`${format} should be clean`)
      return performance.now() - start
    }).sort((a, b) => a - b)
    return { format, megabytes: Math.round(bytes.length / 1e6), milliseconds: Math.round(runs[2]) }
  })
}

const [redis, killed] = [await compareRedis(), await killWriters(100)]
const sqlite = compareSqlite()
const proof = {
  measuredOn: new Date().toISOString().slice(0, 10),
  machine: `${cpus().length} cores of ${cpus()[0].model.trim()}, Node.js ${process.versions.node}`,
  sqlite, redis, killed, timing: timing(),
}
writeFileSync(join(import.meta.dirname, '../src/proof.json'), `${JSON.stringify(proof, null, 2)}\n`)
console.log(JSON.stringify(proof, null, 2))
