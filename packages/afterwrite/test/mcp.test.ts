import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { afterAll, beforeAll, expect, test } from 'vitest'

const dir = mkdtempSync(join(tmpdir(), 'afterwrite-'))
const path = join(dir, 'events.jsonl')
writeFileSync(path, '{"a":1}\noops\n{"a":3}\n')
const client = new Client({ name: 'test', version: '1' })
const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as any

beforeAll(() => client.connect(new StdioClientTransport({ command: process.execPath, args: [join(import.meta.dirname, '../src/cli.ts'), 'mcp'] })))
afterAll(() => client.close())

test('an assistant can list the tools and read a damaged log', async () => {
  const { tools } = await client.listTools()
  expect(tools.map((t) => t.name).sort()).toEqual(['crash_test', 'inspect_log', 'list_formats', 'recover_log', 'show_record'])
  expect((await call('inspect_log', { path })).structuredContent).toMatchObject({ file: 'events.jsonl', verdict: 'damage_inside', safeEnd: 8 })
  expect((await call('show_record', { path, number: 2 })).structuredContent).toMatchObject({ status: 'damaged', hex: expect.stringContaining('oops') })
  expect((await call('crash_test', { path, cut: 5 })).structuredContent).toMatchObject({ kept: 0, total: 1, bytesDropped: 5 })
})

test('recovering writes a new file, and never over an existing one', async () => {
  const output = join(dir, 'fixed.jsonl')
  expect((await call('recover_log', { path, output, salvage: true })).structuredContent).toMatchObject({ kept: 2, dropped: 1, warning: expect.any(String) })
  expect(readFileSync(output, 'utf8')).toBe('{"a":1}\n{"a":3}\n')
  const again = await call('recover_log', { path, output: path })
  expect(again).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('already exists') }] })
  expect(readFileSync(path, 'utf8')).toContain('oops')
})

test('a mistake is explained to the assistant', async () => {
  const result = await call('inspect_log', { path: join(dir, 'nothing') })
  expect(result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('does not exist') }] })
  expect(existsSync(join(dir, 'nothing'))).toBe(false)
})
