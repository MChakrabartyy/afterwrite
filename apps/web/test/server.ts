// Runs the real Worker in Cloudflare's own local runtime, with an empty database in a new folder.
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const web = join(import.meta.dirname, '..')
const wrangler = join(web, '../../node_modules/.bin/wrangler')
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }

export async function startServer(port: number) {
  const state = mkdtempSync(join(tmpdir(), 'afterwrite-state-'))
  const made = spawnSync(wrangler, ['d1', 'migrations', 'apply', 'afterwrite', '--local', '--persist-to', state], { cwd: web, env, encoding: 'utf8' })
  if (made.status !== 0) throw new Error(made.stderr + made.stdout)
  const child = spawn(wrangler, ['dev', '--port', String(port), '--persist-to', state, '--show-interactive-dev-session=false'], { cwd: web, env, detached: true })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  const origin = `http://localhost:${port}`
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${origin}/api/v1/formats`)).ok) break
    } catch { /* Not listening yet. */ }
    if (i > 150) throw new Error(`The server did not start:\n${output}`)
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  const sql = (command: string) => {
    const run = spawnSync(wrangler, ['d1', 'execute', 'afterwrite', '--local', '--persist-to', state, '--json', '--command', command], { cwd: web, env, encoding: 'utf8' })
    if (run.status !== 0) throw new Error(run.stderr + run.stdout)
    return JSON.parse(run.stdout)[0].results
  }
  return { origin, sql, output: () => output, stop: () => { process.kill(-child.pid!, 'SIGTERM') } }
}
