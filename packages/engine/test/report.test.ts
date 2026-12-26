import { expect, test } from 'vitest'
import { inspect, report } from '../src/index.ts'
import { text } from './fixtures.ts'

const of = (value: string) => {
  const bytes = text(value)
  return report(bytes, inspect(bytes, { name: 'a.jsonl' }))
}

test('the headline says what happened in one or two sentences', () => {
  expect(of('{"a":1}\n').headline).toBe('Nothing is missing. The 1 line in this file is intact.')
  expect(of('{"a":1}\n{"a":2}\n{"a"').headline).toBe('The last write never finished. The 2 lines before it are intact.')
  expect(of('{"a":1}\n{"a"\n{"a":3}\n').headline).toBe('Line 2 is damaged. The 1 line before it is intact, and 1 line after it can still be read.')
  expect(of('oops\n').headline).toBe('Line 1 is damaged. Nothing comes before it.')
})

test('the report names the first problem and what it holds', () => {
  expect(of('{"a":1}\n{"a"\n').stop).toEqual({ number: 2, start: 8, end: 13, status: 'damaged', parts: 1, reason: 'Not valid JSON.', label: '{"a"' })
})

test('a file with thousands of changes in status still gives a short report', () => {
  const result = of('{"a":1}\nx\n'.repeat(5000))
  expect(result.segments.length).toBe(500)
  expect(result.segmentsLeftOut).toBe(9500)
})
