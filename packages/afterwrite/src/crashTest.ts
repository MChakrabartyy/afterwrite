// Run a program against a log that was cut off at many different points.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import type { Scan } from '@afterwrite/engine'
import { Mistake } from './files.ts'

const MOST_CUTS = 400
const TIME_LIMIT = 30_000

export interface Failure {
  cut: number
  /** How many units recovery keeps at this cut. */
  kept: number
  why: string
}

/** Every `every` bytes, or by default the points around the end of each unit, where mistakes hide. */
export function chooseCuts(scan: Scan, every?: number): number[] {
  const cuts = new Set([0, scan.size])
  if (every) {
    for (let cut = 0; cut <= scan.size; cut += every) cuts.add(cut)
  } else {
    const step = Math.max(1, Math.ceil((scan.units.length * 4) / MOST_CUTS))
    for (let i = 0; i < scan.units.length; i += step) {
      const { start, end } = scan.units[i]
      for (const cut of [start + 1, (start + end) >> 1, end - 1, end]) cuts.add(cut)
    }
  }
  return [...cuts].sort((a, b) => a - b)
}

export function crashTest(path: string, bytes: Uint8Array, scan: Scan, cuts: number[], command: string[]): Failure[] {
  if (!command.some((word) => word.includes('{}') || word.includes('{dir}'))) {
    throw new Mistake('The command needs {} where the path of the cut file goes, or {dir} for its folder.')
  }
  // A SQLite log is only useful next to its database.
  const database = scan.format === 'sqlite-wal' ? resolve(path).replace(/-wal$/, '') : undefined
  const companion = database && database !== resolve(path) && fs.existsSync(database) ? database : undefined
  const work = fs.mkdtempSync(join(tmpdir(), 'afterwrite-crash-'))
  const failures: Failure[] = []
  try {
    cuts.forEach((cut, i) => {
      // The program may change its files, so every run gets a new folder.
      const dir = join(work, String(i))
      fs.mkdirSync(dir)
      const target = join(dir, basename(path))
      fs.writeFileSync(target, bytes.subarray(0, cut))
      if (companion) fs.copyFileSync(companion, join(dir, basename(companion)))
      const [program, ...args] = command.map((word) => word.replaceAll('{}', target).replaceAll('{dir}', dirname(target)))
      const run = spawnSync(program, args, { encoding: 'utf8', timeout: TIME_LIMIT, stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 1 << 26 })
      const code = (run.error as NodeJS.ErrnoException | undefined)?.code
      if (code === 'ENOENT') throw new Mistake(`${program} could not be started. Is it installed?`)
      if (run.status !== 0) {
        const line = run.stderr?.split('\n').find((l) => /error|exception/i.test(l))?.trim().slice(0, 160)
        failures.push({
          cut, kept: scan.survivorsAt(cut).kept,
          why: code === 'ETIMEDOUT' ? 'took longer than 30 seconds' : line || (run.signal ? `stopped by ${run.signal}` : `exit code ${run.status}`),
        })
      }
      fs.rmSync(dir, { recursive: true, force: true })
    })
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  return failures
}
