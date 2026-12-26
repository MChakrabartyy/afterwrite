import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const cli = join(import.meta.dirname, '../src/cli.ts')
const dir = mkdtempSync(join(tmpdir(), 'afterwrite-'))
const run = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: dir })
  return { status, stdout, stderr }
}
const file = (name: string, content: string) => {
  writeFileSync(join(dir, name), content)
  return name
}
const clean = file('clean.jsonl', '{"a":1}\n{"a":2}\n')
const torn = file('torn.jsonl', '{"a":1}\n{"a":2}\n{"a"')
const damaged = file('damaged.jsonl', '{"a":1}\noops\n{"a":3}\n')

test('inspect explains the file, and its exit code tells the three outcomes apart', () => {
  expect(run('inspect', clean)).toMatchObject({ status: 0, stderr: '' })
  expect(run('inspect', torn)).toMatchObject({ status: 1 })
  const result = run('inspect', damaged)
  expect(result.status).toBe(2)
  expect(result.stdout).toContain('Line 2 is damaged')
  expect(result.stdout).toContain('Not valid JSON.')
})

test('inspect can print the whole report as JSON', () => {
  expect(JSON.parse(run('inspect', torn, '--json').stdout)).toMatchObject({ format: 'jsonl', verdict: 'torn_end', safeEnd: 16 })
})

test('recover writes a new file and never replaces one', () => {
  expect(run('recover', damaged, '-o', 'fixed.jsonl').status).toBe(0)
  expect(readFileSync(join(dir, 'fixed.jsonl'), 'utf8')).toBe('{"a":1}\n')
  expect(run('recover', damaged, '-o', 'more.jsonl', '--salvage').stdout).toContain('may depend on')
  expect(readFileSync(join(dir, 'more.jsonl'), 'utf8')).toBe('{"a":1}\n{"a":3}\n')
  expect(run('recover', damaged, '-o', damaged)).toMatchObject({ status: 3, stderr: expect.stringContaining('already exists') })
  expect(readFileSync(join(dir, damaged), 'utf8')).toContain('oops')
})

test('crash-test finds the cuts that a careless loader cannot open', () => {
  file('careless.mjs', "import { readFileSync } from 'node:fs'\nreadFileSync(process.argv[2], 'utf8').split('\\n').filter(Boolean).forEach((l) => JSON.parse(l))\n")
  const result = run('crash-test', clean, '--every', '1', '--', process.execPath, 'careless.mjs', '{}')
  expect(result.status).toBe(1)
  expect(result.stdout).toMatch(/failed at 12 of 17 cuts/)
  expect(result.stdout).toContain('Smallest failing cut: 1 byte')
})

test('crash-test passes a loader that ignores an unfinished end', () => {
  file('careful.mjs', "import { readFileSync } from 'node:fs'\nfor (const l of readFileSync(process.argv[2], 'utf8').split('\\n').slice(0, -1)) JSON.parse(l)\n")
  expect(run('crash-test', clean, '--every', '1', '--', process.execPath, 'careful.mjs', '{}')).toMatchObject({ status: 0 })
})

test('mistakes get one clear line and no stack trace', () => {
  expect(run('inspect', 'missing.jsonl')).toEqual({ status: 3, stdout: '', stderr: 'afterwrite: missing.jsonl does not exist.\n' })
  expect(run('inspect')).toMatchObject({ status: 3, stderr: expect.stringContaining('Which file?') })
  expect(run('explode')).toMatchObject({ status: 3, stderr: expect.stringContaining('explode') })
  expect(run('--help')).toMatchObject({ status: 0, stdout: expect.stringContaining('afterwrite recover') })
  expect(existsSync(join(dir, 'undefined'))).toBe(false)
})
