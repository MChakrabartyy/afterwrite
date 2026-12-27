// Makes the sample files with the real programs, then damages them the way a crash does.
// SQLite picks random numbers for each log, so a new run gives different bytes.
// Needs redis-server. Run: npm run samples -w @afterwrite/web
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { inspect } from '@afterwrite/engine'
import { openLog } from '../../../packages/afterwrite/src/log.ts'

const out = join(import.meta.dirname, '../public/samples')
mkdirSync(out, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'afterwrite-samples-'))
let seed = 20261226
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1))
const time = (second: number) => new Date(Date.UTC(2026, 10, 14, 9, 0, second)).toISOString()

function sqlite() {
  const path = join(work, 'orders.db')
  const db = new DatabaseSync(path)
  db.exec('PRAGMA page_size=1024; PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA synchronous=FULL')
  db.exec(`CREATE TABLE stock (item TEXT PRIMARY KEY, left_over INTEGER NOT NULL);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, customer TEXT NOT NULL, item TEXT NOT NULL REFERENCES stock(item),
      quantity INTEGER NOT NULL, cents INTEGER NOT NULL, placed_at TEXT NOT NULL);
    CREATE INDEX orders_by_customer ON orders(customer);`)
  const items = ['Oak shelf', 'Desk lamp', 'Wool blanket', 'Cork board', 'Clay mug', 'Linen apron', 'Brass hook']
  const people = ['Amara', 'Bilal', 'Chen', 'Dolores', 'Emeka', 'Freya', 'Goran', 'Hana', 'Ivo', 'Jun']
  for (const item of items) db.prepare('INSERT INTO stock VALUES (?, ?)').run(item, 400)
  const order = db.prepare('INSERT INTO orders (customer, item, quantity, cents, placed_at) VALUES (?, ?, ?, ?, ?)')
  const take = db.prepare('UPDATE stock SET left_over = left_over - ? WHERE item = ?')
  const buy = (count: number, second: number) => {
    db.exec('BEGIN')
    for (let i = 0; i < count; i++) {
      const [item, quantity] = [pick(items), between(1, 4)]
      order.run(pick(people), item, quantity, quantity * between(9, 120) * 100, time(second))
      take.run(quantity, item)
    }
    db.exec('COMMIT')
  }
  buy(160, 0)
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  for (let i = 1; i <= 64; i++) buy(between(1, 5), i * 41)
  const database = readFileSync(path)
  const log = new Uint8Array(readFileSync(`${path}-wal`))
  db.close()
  // One 512-byte sector in the middle of a page never reached the disk.
  const unit = inspect(log, { format: 'sqlite-wal' }).units[52]
  const page = unit.start + 24 + 1024
  log.fill(0, page + 24 + 512, page + 24 + 1024)
  writeFileSync(join(out, 'orders.db'), database)
  writeFileSync(join(out, 'orders.db-wal'), log)
}

async function redis() {
  const socket = join(work, 'redis.sock')
  const server = spawn('redis-server', [
    '--port', '0', '--unixsocket', socket, '--dir', work, '--save', '', '--appendonly', 'yes', '--appendfsync', 'always',
  ], { stdio: 'ignore' })
  const gone = new Promise((resolve) => server.once('exit', resolve))
  for (let i = 0; i < 100 && !existsSync(socket); i++) await sleep(50)
  const jobs = ['resize-photo', 'send-receipt', 'rebuild-index', 'sync-calendar', 'expire-cart']
  const commands: string[][] = []
  for (let i = 1; i <= 220; i++) {
    const id = `job:${4100 + i}`
    if (i % 4) commands.push(['RPUSH', 'jobs:waiting', `${pick(jobs)}:${4100 + i}`])
    else {
      commands.push(['MULTI'], ['LPOP', 'jobs:waiting'],
        ['HSET', id, 'state', 'running', 'worker', `w${between(1, 6)}`], ['INCR', 'jobs:started'], ['EXEC'])
    }
  }
  const encode = (words: string[]) => `*${words.length}\r\n${words.map((w) => `$${Buffer.byteLength(w)}\r\n${w}\r\n`).join('')}`
  const client = createConnection(socket)
  client.write([...commands, ['PING']].map(encode).join(''))
  await new Promise<void>((resolve) => {
    let seen = ''
    client.on('data', (chunk) => { if ((seen += chunk).includes('+PONG')) resolve() })
  })
  client.destroy()
  server.kill()
  await gone
  const folder = join(work, 'appendonlydir')
  const log = readFileSync(join(folder, readdirSync(folder).find((f) => f.endsWith('.incr.aof'))!))
  // The file ends 23 bytes early, inside the last transaction.
  writeFileSync(join(out, 'jobs.aof'), log.subarray(0, log.length - 23))
}

function training() {
  let text = ''
  let loss = 4.2
  for (let step = 10; step <= 4200; step += 10) {
    loss = loss * 0.9935 + random() * 0.022
    text += `${JSON.stringify({
      step, loss: Number(loss.toFixed(4)), lr: Number((3e-4 * Math.min(1, step / 400)).toPrecision(3)),
      tokens_per_s: between(8100, 9300), time: time(step * 3),
    })}\n`
  }
  const bytes = new TextEncoder().encode(text)
  // One 4,096-byte block of the disk was set aside but never filled.
  bytes.fill(0, 28672, 28672 + 4096)
  writeFileSync(join(out, 'training.jsonl'), bytes)
}

function payments() {
  const path = join(work, 'payments.awlog')
  const log = openLog(path)
  for (let i = 1; i <= 96; i++) {
    log.append(JSON.stringify({
      payment: `pay_${7000 + i}`, cents: between(300, 90000), currency: pick(['EUR', 'USD', 'INR']),
      state: pick(['authorised', 'captured', 'captured', 'refunded']), at: time(i * 17),
    }))
  }
  log.close()
  const bytes = readFileSync(path)
  writeFileSync(join(out, 'payments.awlog'), bytes.subarray(0, bytes.length - 61))
}

sqlite()
await redis()
training()
payments()
for (const name of readdirSync(out)) {
  if (name === 'orders.db') continue
  const bytes = new Uint8Array(readFileSync(join(out, name)))
  const scan = inspect(bytes, { name })
  console.log(name, bytes.length, scan.verdict, scan.count('safe'), scan.count('damaged'), scan.count('unfinished'), scan.count('readable'))
}
