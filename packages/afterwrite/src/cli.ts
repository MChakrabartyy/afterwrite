#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { FORMATS, formatOf, inspect, plural, recover, report, UnreadableFile, type Scan } from '@afterwrite/engine'
import { chooseCuts, crashTest } from './crashTest.ts'
import { Mistake, nameOf, readFile, writeNew } from './files.ts'

const HELP = `Afterwrite finds where a crashed log's last good write ends, and saves a clean copy.

  afterwrite inspect <file> [--json]
      Show what survived, where it stopped and why.

  afterwrite recover <file> -o <new file> [--salvage] [--database <file>]
      Save a copy without the damage. The original is never changed.
      --salvage   also keep intact data after the damage
      --database  for SQLite: save a complete database instead of a log

  afterwrite crash-test <file> [--every <bytes>] -- <command> {}
      Cut the file at many points and run your program on each piece.
      {} is the path of the cut file, and {dir} is its folder.

  afterwrite mcp
      Let an AI assistant use Afterwrite on this computer, over MCP.

  --format <name>  ${FORMATS.map((f) => f.name).join(', ')}

Exit codes: 0 nothing missing, 1 unfinished end or failed cuts, 2 damage inside, 3 mistake`

const say = (line = '') => process.stdout.write(`${line}\n`)
const number = (n: number) => n.toLocaleString('en')
const colour = (code: number, text: string) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[${code}m${text}\x1b[0m` : text)

/** The file as one line of blocks, with the stop always visible. */
function strip(scan: Scan, width = 60): string {
  const look = { safe: '█', damaged: '╳', unfinished: '╳', readable: '▒', leftover: '·' }
  const cells = Array<string>(width).fill('█')
  for (const { status, start, end } of scan.segments()) {
    const from = Math.min(width - 1, Math.floor((start / scan.size) * width))
    const to = Math.max(from + 1, Math.ceil((end / scan.size) * width))
    for (let i = from; i < to && i < width; i++) if (cells[i] !== '╳') cells[i] = look[status]
  }
  return cells.join('').replace(/╳+/g, (m) => colour(31, m)).replace(/▒+/g, (m) => colour(34, m))
}

function inspectCommand(path: string, scan: Scan, bytes: Uint8Array, json: boolean): number {
  const result = report(bytes, scan)
  if (json) say(JSON.stringify({ file: nameOf(path), ...result }, null, 2))
  else {
    say(`${nameOf(path)}  ${result.title}, ${number(scan.size)} bytes`)
    say(strip(scan))
    say(result.headline)
    if (result.stop) {
      const { stop } = result
      say()
      say(`  Last good write ends at byte ${number(result.safeEnd)}`)
      say(`  ${stop.reason ?? 'It does not follow the one before it.'}`)
      if (stop.label) say(`  It holds: ${stop.label}`)
      say()
      say(`Save a clean copy:  afterwrite recover ${path} -o <new file>`)
    }
    if (result.counts.leftover) say('The end holds old data from an earlier use of this log. Nothing was lost there.')
  }
  return { clean: 0, torn_end: 1, damage_inside: 2 }[scan.verdict]
}

function main(): number | undefined {
  const split = process.argv.indexOf('--', 2)
  const command = split < 0 ? [] : process.argv.slice(split + 1)
  let parsed
  try {
    parsed = parseArgs({
      args: process.argv.slice(2, split < 0 ? undefined : split),
      allowPositionals: true,
      options: {
        output: { type: 'string', short: 'o' }, salvage: { type: 'boolean' }, database: { type: 'string' },
        every: { type: 'string' }, format: { type: 'string' }, json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
      },
    })
  } catch (error) {
    throw new Mistake((error as Error).message.split('\n')[0])
  }
  const { values, positionals: [action, path, ...extra] } = parsed
  if (values.version) return say('0.1.0'), 0
  if (values.help || !action || action === 'help') return say(HELP), 0
  if (action === 'mcp') {
    import('./mcp.ts').then((m) => m.serveLocal())
    return undefined
  }
  if (!['inspect', 'recover', 'crash-test'].includes(action)) throw new Mistake(`There is no command "${action}". Try: afterwrite --help`)
  if (!path) throw new Mistake(`Which file? For example: afterwrite ${action} orders.db-wal`)
  if (extra.length) throw new Mistake(`One file at a time, please. Not expected: ${extra.join(' ')}`)
  const bytes = readFile(path)
  const scan = inspect(bytes, { name: nameOf(path), format: values.format ? formatOf(values.format).name : undefined })
  const unitName = formatOf(scan.format).unitName

  if (action === 'inspect') return inspectCommand(path, scan, bytes, values.json ?? false)

  if (action === 'recover') {
    if (!values.output) throw new Mistake('Where should the copy go? Add: -o <new file>')
    const result = recover(bytes, scan, { salvage: values.salvage, database: values.database ? readFile(values.database) : undefined })
    writeNew(values.output, result.bytes)
    say(`Saved ${values.output} with ${plural(result.kept, unitName)}${result.dropped ? `. Left out ${number(result.dropped)}` : ''}.`)
    if (values.salvage && scan.count('readable')) {
      say(`${plural(scan.count('readable'), unitName)} from after the damage ${scan.count('readable') === 1 ? 'is' : 'are'} included. They may depend on what was lost, so check the copy before relying on it.`)
    }
    return 0
  }

  if (!command.length) throw new Mistake('Which program should open the cut files? Add: -- <command> {}')
  const every = values.every === undefined ? undefined : Number(values.every)
  if (every !== undefined && !(Number.isInteger(every) && every > 0)) throw new Mistake('--every needs a whole number of bytes, 1 or more.')
  const cuts = chooseCuts(scan, every)
  const failures = crashTest(path, bytes, scan, cuts, command)
  if (!failures.length) {
    say(`Your program opened the file at all ${number(cuts.length)} cuts.`)
    return 0
  }
  say(`Your program failed at ${number(failures.length)} of ${number(cuts.length)} cuts.`)
  say(`Smallest failing cut: ${plural(failures[0].cut, 'byte')}, where ${plural(failures[0].kept, unitName)} could still be recovered.`)
  say()
  for (const f of failures.slice(0, 10)) say(`  ${number(f.cut).padStart(12)}  ${f.why}`)
  if (failures.length > 10) say(`  and ${number(failures.length - 10)} more`)
  return 1
}

try {
  process.exitCode = main()
} catch (error) {
  if (!(error instanceof Mistake || error instanceof UnreadableFile)) throw error
  process.stderr.write(`afterwrite: ${error.message}\n`)
  process.exitCode = 3
}
