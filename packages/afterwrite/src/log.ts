// An append-only log that says a record is saved only once the disk says so.
import fs from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { inspect } from '@afterwrite/engine'
import { encodeHeader, encodeRecord, firstNumber, HEADER, RECORD_HEADER } from '@afterwrite/engine/awlog'

export interface LogRecord {
  number: number
  data: Uint8Array
}

export interface Trimmed {
  /** How many bytes of an unfinished write were taken off the end. */
  bytes: number
  /** Where those bytes were saved before the log was shortened. */
  savedTo: string
  reason: string
}

export interface Log {
  /** Set when the log ended in an unfinished write and was repaired while opening. */
  readonly recovered?: Trimmed
  /** Save one record and return its number. When this returns, the record is on the disk. */
  append(data: string | Uint8Array): number
  /** Every record, oldest first. */
  records(): Generator<LogRecord>
  /** Forget every record with a number below `number`. The rest keep their numbers. */
  dropBefore(number: number): void
  close(): void
}

/** Write all of `bytes`, however many calls the system needs for it. */
function writeAll(file: number, bytes: Uint8Array): void {
  for (let at = 0; at < bytes.length;) at += fs.writeSync(file, bytes, at)
}

/** A new or renamed file is only certain to be there after its folder has been synced. */
function syncFolder(path: string): void {
  if (process.platform === 'win32') return // Windows has no way to sync a folder.
  const folder = fs.openSync(dirname(path), 'r')
  try {
    fs.fsyncSync(folder)
  } finally {
    fs.closeSync(folder)
  }
}

/** Put a whole file in place. A crash leaves the old file or the new one, never half of either. */
function replaceFile(path: string, parts: Uint8Array[]): void {
  const temporary = `${path}.new`
  const file = fs.openSync(temporary, 'w')
  try {
    for (const part of parts) writeAll(file, part)
    fs.fsyncSync(file)
  } finally {
    fs.closeSync(file)
  }
  fs.renameSync(temporary, path)
  syncFolder(path)
}

const startedAt = () => Math.round(Date.now() / 1000 - process.uptime())

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Does the program that wrote this lock still run? The lock holds its process id and start time. */
function isHeld(lock: string): boolean {
  const [pid, started] = lock.split(' ').map(Number)
  if (!pid) return true // Created a moment ago, and not filled in yet.
  // After a container restarts, a new program often gets the id that the crashed one had.
  if (pid === process.pid && started) return Math.abs(started - startedAt()) <= 2
  return isRunning(pid)
}

function readIfThere(path: string): string | undefined {
  try {
    return fs.readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

function createIfFree(path: string, content: string): boolean {
  try {
    fs.writeFileSync(path, content, { flag: 'wx' })
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
}

function takeLock(path: string): string {
  const lock = `${path}.lock`
  const mine = `${process.pid} ${startedAt()}`
  if (createIfFree(lock, mine)) return lock
  const refuse = (): never => {
    throw new Error(`${path} is already open in another program. If you are sure that it is not, delete ${lock}.`)
  }
  const found = readIfThere(lock)
  if (found !== undefined && isHeld(found)) refuse()
  // The program that held the lock is gone. The guard lets only one program replace it.
  const guard = `${lock}.guard`
  if (!createIfFree(guard, mine)) {
    throw new Error(`Another program is opening ${path} right now. If none is, delete ${guard}.`)
  }
  try {
    const current = readIfThere(lock)
    if (current !== undefined) {
      if (isHeld(current)) refuse()
      fs.unlinkSync(lock)
    }
    if (!createIfFree(lock, mine)) refuse()
  } finally {
    fs.unlinkSync(guard)
  }
  return lock
}

/** Save the bytes that are about to be cut off, in a new file beside the log. */
function saveTrimmed(path: string, bytes: Uint8Array): string {
  for (let n = 1; ; n++) {
    const target = `${path}.trimmed-${n}`
    if (fs.existsSync(target)) continue
    const file = fs.openSync(target, 'wx')
    try {
      writeAll(file, bytes)
      fs.fsyncSync(file)
    } finally {
      fs.closeSync(file)
    }
    syncFolder(target)
    return target
  }
}

function* recordsIn(bytes: Uint8Array): Generator<LogRecord> {
  for (const u of inspect(bytes, { format: 'afterwrite-log' }).units) {
    yield { number: Number(u.details!.record), data: bytes.subarray(u.start + RECORD_HEADER, u.end) }
  }
}

export function openLog(name: string): Log {
  // Two names for one file must lead to one lock.
  const path = fs.existsSync(name) ? fs.realpathSync(name) : join(fs.realpathSync(dirname(resolve(name))), basename(name))
  const lock = takeLock(path)
  let file: number | undefined
  try {
    if (!fs.existsSync(path)) replaceFile(path, [encodeHeader(1n)])
    file = fs.openSync(path, 'r+')
    const bytes = new Uint8Array(fs.readFileSync(path))
    const scan = inspect(bytes, { format: 'afterwrite-log' })
    const stop = scan.stop
    let recovered: Trimmed | undefined
    if (stop) {
      // Every append waits for the disk, so a crash can only spoil the last one.
      // Anything intact after the stop means that saved data was damaged later.
      if (scan.count('readable') || scan.units.length > scan.count('safe') + 1) {
        throw new Error(`${path} is damaged at byte ${stop.start.toLocaleString('en')}, and intact records come after that. `
          + `It was left as it is. To see what can be saved, run: afterwrite recover ${path} -o <new file>`)
      }
      const rest = bytes.subarray(scan.safeEnd)
      recovered = { bytes: rest.length, savedTo: saveTrimmed(path, rest), reason: stop.reason! }
      fs.ftruncateSync(file, scan.safeEnd)
      fs.fsyncSync(file)
    }
    const last = scan.units[scan.count('safe') - 1]
    const next = last ? BigInt(last.details!.record as string) + 1n : firstNumber(bytes)
    return new OpenLog(path, lock, file, scan.safeEnd, next, recovered)
  } catch (error) {
    if (file !== undefined) fs.closeSync(file)
    fs.unlinkSync(lock)
    throw error
  }
}

class OpenLog implements Log {
  readonly recovered?: Trimmed
  #path: string
  #lock: string
  #file: number
  #end: number
  #next: bigint
  #state: 'open' | 'failed' | 'closed' = 'open'

  constructor(path: string, lock: string, file: number, end: number, next: bigint, recovered?: Trimmed) {
    this.#path = path
    this.#lock = lock
    this.#file = file
    this.#end = end
    this.#next = next
    this.recovered = recovered
  }

  #check(): void {
    if (this.#state === 'closed') throw new Error('This log is closed.')
    if (this.#state === 'failed') {
      throw new Error('An earlier write to this log failed, so what is on the disk is not certain. Close the log and open it again.')
    }
  }

  append(data: string | Uint8Array): number {
    this.#check()
    const number = this.#next
    const record = encodeRecord(number, typeof data === 'string' ? new TextEncoder().encode(data) : data)
    // After a failed sync the system may forget the data and report success next time,
    // so the only safe answer to any error is to read the file again.
    this.#state = 'failed'
    for (let at = 0; at < record.length;) at += fs.writeSync(this.#file, record, at, record.length - at, this.#end + at)
    fs.fsyncSync(this.#file)
    this.#state = 'open'
    this.#end += record.length
    this.#next++
    return Number(number)
  }

  #read(): Uint8Array {
    return new Uint8Array(fs.readFileSync(this.#path)).subarray(0, this.#end)
  }

  *records(): Generator<LogRecord> {
    this.#check()
    yield* recordsIn(this.#read())
  }

  dropBefore(number: number): void {
    this.#check()
    if (!Number.isSafeInteger(number)) throw new RangeError('dropBefore needs a whole number.')
    const bytes = this.#read()
    const first = [BigInt(number), firstNumber(bytes)].reduce((a, b) => (a > b ? a : b))
    const start = first < this.#next ? first : this.#next
    if (start === firstNumber(bytes)) return
    const units = inspect(bytes, { format: 'afterwrite-log' }).units
    const from = units.find((u) => BigInt(u.details!.record as string) >= start)?.start ?? this.#end
    const kept = bytes.subarray(from)
    this.#state = 'failed'
    replaceFile(this.#path, [encodeHeader(start), kept])
    const old = this.#file
    this.#file = fs.openSync(this.#path, 'r+')
    fs.closeSync(old)
    this.#end = HEADER + kept.length
    this.#state = 'open'
  }

  close(): void {
    if (this.#state === 'closed') return
    this.#state = 'closed'
    fs.closeSync(this.#file)
    fs.unlinkSync(this.#lock)
  }
}
