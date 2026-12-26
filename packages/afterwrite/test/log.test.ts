import { spawn } from 'node:child_process'
import fs, { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { inspect } from '@afterwrite/engine'
import { openLog } from '../src/log.ts'

const newPath = () => join(mkdtempSync(join(tmpdir(), 'afterwrite-')), 'orders.awlog')
const texts = (path: string) => {
  const log = openLog(path)
  const found = Array.from(log.records(), (r) => new TextDecoder().decode(r.data))
  log.close()
  return found
}
function sample(count: number) {
  const path = newPath()
  const log = openLog(path)
  for (let i = 1; i <= count; i++) log.append(`order ${i}`)
  log.close()
  return { path, bytes: new Uint8Array(readFileSync(path)) }
}

afterEach(() => { vi.restoreAllMocks() })

test('records come back in order after the log is opened again', () => {
  const { path } = sample(3)
  const log = openLog(path)
  expect(log.recovered).toBeUndefined()
  expect(log.append('order 4')).toBe(4)
  log.close()
  expect(texts(path)).toEqual(['order 1', 'order 2', 'order 3', 'order 4'])
})

test('a log cut at any byte opens with every whole record, and keeps what it trimmed', () => {
  const { bytes } = sample(4)
  const whole = inspect(bytes)
  for (let cut = 24; cut < bytes.length; cut++) {
    const path = newPath()
    writeFileSync(path, bytes.subarray(0, cut))
    const { kept, end } = whole.survivorsAt(cut)
    const log = openLog(path)
    expect(Array.from(log.records()).length, `cut at ${cut}`).toBe(kept)
    expect(log.append('next')).toBe(kept + 1)
    log.close()
    if (end < cut) {
      const saved = readFileSync(log.recovered!.savedTo)
      expect(Buffer.compare(saved, bytes.subarray(end, cut)), `cut at ${cut}`).toBe(0)
    }
    expect(inspect(new Uint8Array(readFileSync(path))).verdict).toBe('clean')
  }
})

test('a log with damage in the middle is refused and left unchanged', () => {
  const { path, bytes } = sample(4)
  bytes[60] ^= 1
  writeFileSync(path, bytes)
  expect(() => openLog(path)).toThrow(/afterwrite recover/)
  expect(Buffer.compare(readFileSync(path), bytes)).toBe(0)
  expect(existsSync(`${path}.lock`)).toBe(false)
})

test('synced records survive any mix of lost sectors in what was written after them', () => {
  const { bytes } = sample(3)
  const extra = sample(40).bytes
  const unsynced = extra.subarray(inspect(extra).units[2].end)
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  for (let round = 0; round < 300; round++) {
    const tail = unsynced.slice(0, Math.floor(random() * unsynced.length))
    for (let at = 0; at < tail.length; at += 64) if (random() < 0.3) tail.fill(0, at, at + 64)
    const path = newPath()
    writeFileSync(path, Buffer.concat([bytes, tail]))
    const scan = inspect(new Uint8Array(readFileSync(path)))
    expect(scan.count('safe'), `round ${round}`).toBeGreaterThanOrEqual(3)
  }
})

test('a writer killed at any moment loses nothing it was told was saved', async () => {
  for (let round = 0; round < 12; round++) {
    const path = newPath()
    const child = spawn(process.execPath, [join(import.meta.dirname, 'writer.ts'), path])
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    await new Promise<void>((resolve) => child.stdout.once('data', () => setTimeout(resolve, 5 + round * 7)))
    child.kill('SIGKILL')
    await new Promise((resolve) => child.once('close', resolve))
    const told = output.split('\n').slice(0, -1).length
    const found = texts(path)
    expect(told).toBeGreaterThan(0)
    expect(found.length).toBeGreaterThanOrEqual(told)
    expect(found).toEqual(found.map((_, i) => `record ${i + 1}`))
  }
}, 60_000)

test('after the disk refuses a write, the log takes no more until it is opened again', () => {
  const path = newPath()
  const log = openLog(path)
  log.append('one')
  vi.spyOn(fs, 'fsyncSync').mockImplementationOnce(() => { throw new Error('EIO: i/o error') })
  expect(() => log.append('two')).toThrow('EIO')
  expect(() => log.append('three')).toThrow(/open it again/)
  log.close()
  expect(texts(path)[0]).toBe('one')
})

test('only one program can have the log open', () => {
  const path = newPath()
  const log = openLog(path)
  expect(() => openLog(path)).toThrow(/already open/)
  log.close()
  openLog(path).close()
})

test('a lock left by a program that no longer runs is replaced', async () => {
  const { path } = sample(1)
  const child = spawn(process.execPath, ['-e', ''])
  await new Promise((resolve) => child.once('close', resolve))
  writeFileSync(`${path}.lock`, String(child.pid))
  expect(texts(path)).toEqual(['order 1'])
})

test('dropping old records keeps the numbers of the rest', () => {
  const { path } = sample(5)
  const log = openLog(path)
  log.dropBefore(4)
  expect(Array.from(log.records(), (r) => r.number)).toEqual([4, 5])
  expect(log.append('order 6')).toBe(6)
  log.close()
  expect(texts(path)).toEqual(['order 4', 'order 5', 'order 6'])
  expect(readdirSync(join(path, '..'))).toEqual(['orders.awlog'])
})

test('dropping every record still continues the numbering', () => {
  const { path } = sample(2)
  const log = openLog(path)
  log.dropBefore(3)
  log.close()
  const again = openLog(path)
  expect(again.append('order 3')).toBe(3)
  again.close()
})

test('a last record that arrived with holes in it is trimmed, saved and explained', () => {
  const { path, bytes } = sample(3)
  bytes.fill(0, bytes.length - 4)
  writeFileSync(path, bytes)
  const log = openLog(path)
  expect(log.recovered).toMatchObject({ bytes: 31, reason: 'This record does not match its checksum.' })
  log.close()
  expect(texts(path)).toEqual(['order 1', 'order 2'])
})

test('a lock from before a restart does not count, even with the same process id', () => {
  const { path } = sample(1)
  writeFileSync(`${path}.lock`, `${process.pid} 1000`)
  expect(texts(path)).toEqual(['order 1'])
})

test('a lock that is not filled in yet belongs to a program that is just opening the log', () => {
  const { path } = sample(1)
  writeFileSync(`${path}.lock`, '')
  expect(() => openLog(path)).toThrow(/already open/)
})
