import { availableParallelism } from 'node:os'
import { expect, test } from 'vitest'
import { inspect, recover } from '../src/index.ts'
import { redisCheckedEnd, redisLog, scratch, text } from './fixtures.ts'

const log = await redisLog([
  ['SET', 'cart:1', 'two\r\nlines'],
  ['MULTI'], ['SET', 'stock', '4'], ['DECR', 'stock'], ['EXEC'],
  ['RPUSH', 'orders', 'a', 'b', 'c'],
  ['SET', 'last', ''],
])
const options = { name: 'appendonly.aof.1.incr.aof' }
const whole = inspect(log, options)

/** Compare with Redis' own checker for many versions of the file at once. */
async function compare(versions: { label: string; bytes: Uint8Array }[]) {
  const dir = scratch()
  let next = 0
  await Promise.all(Array.from({ length: availableParallelism() }, async (_, lane) => {
    while (next < versions.length) {
      const { label, bytes } = versions[next++]
      expect(inspect(bytes, { format: 'redis-aof' }).safeEnd, label).toBe(await redisCheckedEnd(dir, bytes, lane))
    }
  }))
}

test('a transaction counts as one unit', () => {
  expect(whole.verdict).toBe('clean')
  expect(whole.units.map((u) => u.parts)).toEqual([1, 1, 4, 1, 1])
})

test('agrees with redis-check-aof when the log is cut at any byte', async () => {
  await compare(Array.from({ length: log.length }, (_, i) => ({ label: `cut at ${i + 1}`, bytes: log.slice(0, i + 1) })))
  for (let cut = 1; cut <= log.length; cut++) {
    expect(whole.survivorsAt(cut).end, `cut at ${cut}`).toBe(inspect(log.slice(0, cut), options).safeEnd)
  }
}, 120_000)

test('agrees with redis-check-aof when any one byte is changed', async () => {
  await compare(Array.from(log, (byte, at) => {
    const bytes = log.slice()
    bytes[at] = byte ^ 0x11
    return { label: `byte ${at} changed`, bytes }
  }))
}, 120_000)

test('commands after damage are found again', () => {
  const changed = log.slice()
  changed[whole.units[1].start] = 0x21
  const scan = inspect(changed, options)
  expect(scan.verdict).toBe('damage_inside')
  expect(scan.count('readable')).toBe(3)
  expect(recover(changed, scan).kept).toBe(1)
  const more = recover(changed, scan, { salvage: true })
  expect(more.kept).toBe(4)
  expect(inspect(more.bytes, options).verdict).toBe('clean')
})

test('the end of a transaction whose start was damaged is not offered as readable', () => {
  const changed = log.slice()
  changed[whole.units[2].start] = 0x21
  const scan = inspect(changed, options)
  expect(scan.units.filter((u) => u.status === 'readable').map((u) => u.number)).toEqual([scan.units.length - 1, scan.units.length])
})

test('timestamps between commands are accepted', () => {
  const stamped = new Uint8Array([...text('#TS:1766710000\r\n'), ...log])
  expect(inspect(stamped, options).verdict).toBe('clean')
  const cut = inspect(new Uint8Array([...log, ...text('#TS:17667')]), options)
  expect(cut.verdict).toBe('torn_end')
  expect(cut.safeEnd).toBe(log.length)
})

test('a snapshot file is refused with the name of the file to open instead', () => {
  expect(() => inspect(text('REDIS0011\xfa'), { name: 'appendonly.aof.1.base.rdb' })).toThrow(/incr\.aof/)
})
