// Files written by the real programs, so the readers are tested against what those
// programs actually do and not against our idea of them.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)

export const text = (value: string) => new TextEncoder().encode(value)

/** A new folder in the system's temporary folder, which the system empties by itself. */
export const scratch = () => mkdtempSync(join(tmpdir(), 'afterwrite-'))

/** A database and its log, copied while SQLite still has them open. Transaction 1 makes the table. */
export function sqliteFiles({ inserts = 5, restart = false } = {}) {
  const path = join(scratch(), 'shop.db')
  const db = new DatabaseSync(path)
  db.exec('PRAGMA page_size=512; PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0')
  db.exec('CREATE TABLE orders(id INTEGER PRIMARY KEY, item TEXT)')
  const add = db.prepare('INSERT INTO orders(item) VALUES (?)')
  for (let i = 1; i <= inserts; i++) add.run(`order ${i} `.repeat(i === 3 ? 60 : 3))
  if (restart) {
    db.exec('PRAGMA wal_checkpoint(RESTART)')
    add.run('after the restart')
  }
  const files = {
    database: new Uint8Array(readFileSync(path)),
    log: new Uint8Array(readFileSync(`${path}-wal`)),
  }
  db.close()
  return files
}

/**
 * How many rows SQLite itself shows for a database and log. -1 when the table does not exist.
 * SQLite clears its own log when it closes, so one folder can serve many calls.
 */
export function sqliteRows(dir: string, database: Uint8Array, log = new Uint8Array()): number {
  const path = join(dir, 'check.db')
  writeFileSync(path, database)
  writeFileSync(`${path}-wal`, log)
  const db = new DatabaseSync(path)
  try {
    return (db.prepare('SELECT count(*) AS n FROM orders').get() as { n: number }).n
  } catch (error) {
    if (String(error).includes('no such table')) return -1
    throw error
  } finally {
    db.close()
  }
}

export function sqliteIntegrity(database: Uint8Array): string {
  const path = join(scratch(), 'integrity.db')
  writeFileSync(path, database)
  const db = new DatabaseSync(path)
  try {
    return (db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check
  } finally {
    db.close()
  }
}

/** The command log of a real Redis server after the given commands. */
export async function redisLog(commands: string[][]): Promise<Uint8Array> {
  const dir = scratch()
  const socket = join(dir, 'redis.sock')
  const server = spawn('redis-server', [
    '--port', '0', '--unixsocket', socket, '--dir', dir, '--save', '',
    '--appendonly', 'yes', '--appendfsync', 'always',
  ], { stdio: 'ignore' })
  try {
    for (let i = 0; i < 100 && !existsSync(socket); i++) await sleep(50)
    const client = createConnection(socket)
    const encode = (words: string[]) =>
      `*${words.length}\r\n${words.map((w) => `$${Buffer.byteLength(w)}\r\n${w}\r\n`).join('')}`
    client.write([...commands, ['PING']].map(encode).join(''))
    await new Promise<void>((resolve, reject) => {
      let seen = ''
      client.on('error', reject)
      client.on('data', (chunk) => {
        seen += chunk
        if (seen.includes('+PONG')) resolve()
      })
    })
    client.destroy()
    const folder = existsSync(join(dir, 'appendonlydir')) ? join(dir, 'appendonlydir') : dir
    const name = readdirSync(folder).find((f) => f.endsWith('.incr.aof') || f === 'appendonly.aof')!
    return new Uint8Array(readFileSync(join(folder, name)))
  } finally {
    server.kill()
    await new Promise((resolve) => server.once('exit', resolve))
  }
}

/** Where Redis' own checker says the good part of a command log ends. */
export async function redisCheckedEnd(dir: string, log: Uint8Array, lane = 0): Promise<number> {
  const path = join(dir, `check-${lane}.aof`)
  writeFileSync(path, log)
  let output: string
  try {
    output = (await run('redis-check-aof', [path])).stdout
  } catch (error) {
    output = (error as { stdout: string }).stdout
  }
  const found = /ok_up_to=(\d+)/.exec(output)
  if (!found) throw new Error(`redis-check-aof said: ${output}`)
  return Number(found[1])
}
