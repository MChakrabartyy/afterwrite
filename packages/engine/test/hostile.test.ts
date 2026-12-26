// Files built to make a reader do the same work over and over.
import { expect, test } from 'vitest'
import { inspect } from '../src/index.ts'
import { encodeHeader } from '../src/formats/awlog.ts'
import { text } from './fixtures.ts'

const timed = (work: () => void) => {
  const start = performance.now()
  work()
  return performance.now() - start
}

test('an Afterwrite log full of false record starts is given up on quickly', () => {
  const size = 1024 * 1024
  const bytes = new Uint8Array(size)
  bytes.set(encodeHeader(1n))
  for (let at = 24; at + 24 < size; at += 24) {
    bytes.set([0xaf, 0x7e, 0x12, 0xec], at)
    new DataView(bytes.buffer).setUint32(at + 4, size - at - 24, true)
    bytes[at + 20] = 1
  }
  let scan!: ReturnType<typeof inspect>
  expect(timed(() => { scan = inspect(bytes) })).toBeLessThan(1000)
  expect(scan.units).toHaveLength(1)
  expect(scan.stop).toMatchObject({ status: 'damaged', reason: expect.stringContaining('stopped looking') })
})

test('a Redis log with commands nested in values is given up on quickly', () => {
  const inner = '*999999\r\n$2\r\nab'
  const bytes = text('*999999\r\n$x\r\n' + `$${inner.length}\r\n${inner}\r\n`.repeat(50_000))
  let scan!: ReturnType<typeof inspect>
  expect(timed(() => { scan = inspect(bytes, { format: 'redis-aof' }) })).toBeLessThan(1000)
  expect(scan.stop?.reason).toContain('stopped looking')
})
