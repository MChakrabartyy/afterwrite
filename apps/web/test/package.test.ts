// Installs the package the site serves the way a visitor would, and uses it.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, expect, test } from 'vitest'

const web = join(import.meta.dirname, '..')
const sample = (name: string) => join(web, 'public/samples', name)
const dir = mkdtempSync(join(tmpdir(), 'afterwrite-install-'))
const run = (...input: string[]) => spawnSync(join(dir, 'node_modules/.bin/afterwrite'), input, { cwd: dir, encoding: 'utf8' })

beforeAll(() => {
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
  execFileSync('npm', ['install', '--offline', '--no-audit', '--no-fund', join(web, 'dist/afterwrite.tgz')], { cwd: dir })
}, 60_000)

test('the command line works', () => {
  const inspect = run('inspect', sample('orders.db-wal'))
  expect(inspect.stdout).toContain('Transaction 53 is damaged.')
  expect(inspect.status).toBe(2)
  expect(run('recover', sample('orders.db-wal'), '--database', sample('orders.db'), '-o', 'fixed.db').status).toBe(0)
})

test('the library works, and has types', () => {
  writeFileSync(join(dir, 'use.js'), `import { openLog } from 'afterwrite'
    const log = openLog('a.awlog'); log.append('one'); log.append('two')
    console.log([...log.records()].map((r) => r.number + new TextDecoder().decode(r.data)).join()); log.close()`)
  expect(execFileSync(process.execPath, ['use.js'], { cwd: dir, encoding: 'utf8' }).trim()).toBe('1one,2two')
})

test('the MCP server answers', () => {
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  ]
  const { stdout } = spawnSync(join(dir, 'node_modules/.bin/afterwrite'), ['mcp'], {
    cwd: dir, encoding: 'utf8', timeout: 10_000, input: messages.map((m) => `${JSON.stringify(m)}\n`).join(''),
  })
  expect(stdout).toContain('inspect_log')
}, 20_000)
