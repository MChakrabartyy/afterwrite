import { expect, test } from 'vitest'
import { inspect, recover, UnreadableFile } from '../src/index.ts'
import { scratch, sqliteFiles, sqliteIntegrity, sqliteRows } from './fixtures.ts'

const FRAME = 24 + 512
const { database, log } = sqliteFiles()
const whole = inspect(log, { name: 'shop.db-wal' })

/** Transaction 1 creates the table, so SQLite shows one row fewer than there are transactions. */
const rowsAccordingToUs = (bytes: Uint8Array) => {
  try {
    return inspect(bytes, { format: 'sqlite-wal' }).count('safe') - 1
  } catch (error) {
    if (error instanceof UnreadableFile) return -1
    throw error
  }
}

test('reads every transaction of an undamaged log', () => {
  expect(whole.verdict).toBe('clean')
  expect(whole.count('safe')).toBe(6)
  expect(whole.safeEnd).toBe(log.length)
})

test('agrees with SQLite when the log is cut at any byte', () => {
  const dir = scratch()
  for (let cut = 0; cut <= log.length; cut++) {
    const part = log.slice(0, cut)
    const expected = sqliteRows(dir, database, part)
    expect(rowsAccordingToUs(part), `cut at ${cut}`).toBe(expected)
    expect(whole.survivorsAt(cut).kept - 1, `predicted for a cut at ${cut}`).toBe(expected)
  }
}, 120_000)

test('agrees with SQLite when any one byte is changed', () => {
  const dir = scratch()
  for (let at = 0; at < log.length; at++) {
    const changed = log.slice()
    changed[at] ^= 0x41
    expect(rowsAccordingToUs(changed), `byte ${at} changed`).toBe(sqliteRows(dir, database, changed))
  }
}, 120_000)

test('damage inside the log is named, and later transactions are shown as readable', () => {
  const changed = log.slice()
  const second = whole.units[1]
  changed[second.start + 100] ^= 1
  const scan = inspect(changed, { name: 'shop.db-wal' })
  expect(scan.verdict).toBe('damage_inside')
  expect(scan.safeEnd).toBe(second.start)
  expect(scan.stop).toMatchObject({ number: 2, status: 'damaged' })
  expect(scan.stop!.details!.damage).toMatchObject({ byte: second.start, frame: 3 })
  expect(scan.count('readable')).toBeGreaterThan(0)
})

test('a damaged salt is damage, not old data', () => {
  const changed = log.slice()
  changed[log.length - FRAME + 9] ^= 1
  const scan = inspect(changed, { format: 'sqlite-wal' })
  expect(scan.stop?.status).toBe('damaged')
  expect(scan.count('leftover')).toBe(0)
})

test('space that was set aside but never written is an unfinished end', () => {
  const padded = new Uint8Array(log.length + FRAME * 2)
  padded.set(log)
  const scan = inspect(padded, { format: 'sqlite-wal' })
  expect(scan.verdict).toBe('torn_end')
  expect(scan.safeEnd).toBe(log.length)
})

test('data left from before a restart is not reported as a loss', () => {
  const files = sqliteFiles({ restart: true })
  const scan = inspect(files.log, { format: 'sqlite-wal' })
  expect(scan.verdict).toBe('clean')
  expect(scan.count('safe')).toBe(1)
  expect(scan.count('leftover')).toBe(1)
  expect(sqliteRows(scratch(), files.database, files.log)).toBe(6)
})

test('the recovered log and database open in SQLite with the same rows', () => {
  const dir = scratch()
  const damaged = log.slice()
  damaged[whole.units[4].start + 60] ^= 1
  const scan = inspect(damaged, { format: 'sqlite-wal' })
  const copy = recover(damaged, scan)
  expect(copy.kept).toBe(4)
  expect(inspect(copy.bytes, { format: 'sqlite-wal' }).verdict).toBe('clean')
  expect(sqliteRows(dir, database, copy.bytes)).toBe(3)

  const merged = recover(damaged, scan, { database })
  expect(sqliteRows(dir, merged.bytes)).toBe(3)
  expect(sqliteIntegrity(merged.bytes)).toBe('ok')
})

test('the database itself, and files that are not logs, get a plain explanation', () => {
  expect(() => inspect(database, { name: 'shop.db' })).toThrow(/-wal/)
  expect(() => inspect(log.slice(0, 20), { name: 'shop.db-wal' })).toThrow(UnreadableFile)
})
