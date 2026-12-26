import { expect, test } from 'vitest'
import { fingerprint, inspect, UnreadableFile } from '../src/index.ts'
import { text } from './fixtures.ts'

test('an empty file and an unknown file each get an explanation', () => {
  expect(() => inspect(new Uint8Array(), { name: 'a.jsonl' })).toThrow(/empty/)
  expect(() => inspect(text('hello there'), { name: 'notes.txt' })).toThrow(/does not look like/)
})

test('a file is recognised by its content before its name', () => {
  expect(inspect(text('{"a":1}\n{"a":2}\n'), { name: 'data.bin' }).format).toBe('jsonl')
  expect(inspect(text('*1\r\n$4\r\nPING\r\n'), { name: 'data.jsonl' }).format).toBe('redis-aof')
})

test('an unknown format name is refused', () => {
  expect(() => inspect(text('{}'), { format: 'nope' as never })).toThrow(UnreadableFile)
})

test('segments join neighbours with the same status and cover the file', () => {
  const scan = inspect(text('{"a":1}\n{"a":2}\noops\n{"a":3}\n'), { name: 'a.jsonl' })
  expect(scan.segments()).toEqual([
    { status: 'safe', start: 0, end: 16, first: 1, last: 2 },
    { status: 'damaged', start: 16, end: 21, first: 3, last: 3 },
    { status: 'readable', start: 21, end: 29, first: 4, last: 4 },
  ])
})

test('the fingerprint is the SHA-256 other tools print', async () => {
  expect(await fingerprint(text('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})
