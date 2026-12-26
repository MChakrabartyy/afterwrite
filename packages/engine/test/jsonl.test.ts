import { expect, test } from 'vitest'
import { inspect, recover } from '../src/index.ts'
import { text } from './fixtures.ts'

const options = { name: 'events.jsonl' }
const log = text('\n{"id":1,"note":"caf\u00e9"}\r\n[1,2]\n\n12\n"done"\n{"id":2}\n')

test('reads one value per line and ignores blank lines', () => {
  const scan = inspect(log, options)
  expect(scan.verdict).toBe('clean')
  expect(scan.units.length).toBe(5)
  expect(scan.safeEnd).toBe(log.length)
})

test('a prediction for any cut matches reading the cut file', () => {
  const whole = inspect(log, options)
  for (let cut = 1; cut <= log.length; cut++) {
    const real = inspect(log.slice(0, cut), options)
    expect(whole.survivorsAt(cut), `cut at ${cut}`).toEqual({ kept: real.count('safe'), end: real.safeEnd })
  }
})

test('a number at the very end is not trusted, because it may have been longer', () => {
  const scan = inspect(text('{"a":1}\n12'), options)
  expect(scan.verdict).toBe('torn_end')
  expect(scan.stop?.reason).toMatch(/file ends/)
})

test('a broken line in the middle is damage, and the lines after it are readable', () => {
  const file = text('{"a":1}\n{"a":2,}\n{"a":3}\n')
  const scan = inspect(file, options)
  expect(scan.verdict).toBe('damage_inside')
  expect(scan.units.map((u) => u.status)).toEqual(['safe', 'damaged', 'readable'])
  expect(new TextDecoder().decode(recover(file, scan, { salvage: true }).bytes)).toBe('{"a":1}\n{"a":3}\n')
})

test('zeros left by a power cut are named as such', () => {
  const file = new Uint8Array(4096)
  file.set(text('{"a":1}\n'))
  const scan = inspect(file, options)
  expect(scan.verdict).toBe('torn_end')
  expect(scan.stop?.reason).toMatch(/zeros/)
  expect(scan.safeEnd).toBe(8)
})

test('bytes that are not text are damage', () => {
  const scan = inspect(new Uint8Array([...text('{"a":"'), 0xff, ...text('"}\n{"a":2}\n')]), options)
  expect(scan.stop?.reason).toMatch(/not text/)
})

test('a recovered copy ends with a line break, so the next line cannot join the last one', () => {
  const file = text('{"a":1}\n{"a":2}')
  expect(new TextDecoder().decode(recover(file, inspect(file, options)).bytes)).toBe('{"a":1}\n{"a":2}\n')
})
