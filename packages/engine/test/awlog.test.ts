import { expect, test } from 'vitest'
import { inspect, recover, UnreadableFile } from '../src/index.ts'
import { encodeHeader, encodeRecord } from '../src/formats/awlog.ts'
import { text } from './fixtures.ts'

const build = (sequences: number[], base = 1n) => new Uint8Array([
  ...encodeHeader(base),
  ...sequences.flatMap((n) => [...encodeRecord(BigInt(n), text(`record ${n}`.repeat(n)))]),
])
const log = build([1, 2, 3, 4])
const whole = inspect(log, {})

test('is recognised by its content alone', () => {
  expect(whole.format).toBe('afterwrite-log')
  expect(whole.verdict).toBe('clean')
  expect(whole.units.length).toBe(4)
})

test('a prediction for any cut matches reading the cut file', () => {
  for (let cut = 24; cut <= log.length; cut++) {
    const real = inspect(log.slice(0, cut), {})
    expect(whole.survivorsAt(cut), `cut at ${cut}`).toEqual({ kept: real.count('safe'), end: real.safeEnd })
    expect(real.verdict).toBe(real.safeEnd === cut ? 'clean' : 'torn_end')
  }
})

test('changing any one byte never lets a changed record through', () => {
  for (let at = 0; at < log.length; at++) {
    const changed = log.slice()
    changed[at] ^= 0x41
    if (at < 24) {
      expect(() => inspect(changed, { format: 'afterwrite-log' }), `byte ${at}`).toThrow(UnreadableFile)
      continue
    }
    const hit = whole.units.findIndex((u) => at >= u.start && at < u.end)
    const scan = inspect(changed, {})
    expect(scan.count('safe'), `byte ${at}`).toBe(hit)
    expect(scan.safeEnd).toBe(whole.units[hit].start)
    if (hit < 3) expect(scan.count('readable'), `byte ${at}`).toBe(3 - hit)
  }
})

test('a missing record is reported even though every record present is intact', () => {
  const scan = inspect(build([1, 2, 4]), {})
  expect(scan.safeEnd).toBe(whole.units[2].start)
  expect(scan.stop?.reason).toMatch(/Record 3 is missing/)
})

test('a strict copy reads as clean', () => {
  const cut = log.slice(0, -3)
  const copy = recover(cut, inspect(cut, {}))
  expect(copy).toMatchObject({ kept: 3, dropped: 1 })
  expect(inspect(copy.bytes, {}).verdict).toBe('clean')
})

test('a salvaged copy is renumbered so that it reads as clean', () => {
  const changed = log.slice()
  changed[whole.units[1].start + 30] ^= 1
  const copy = recover(changed, inspect(changed, {}), { salvage: true })
  expect(copy.kept).toBe(3)
  expect(inspect(copy.bytes, {}).verdict).toBe('clean')
})
