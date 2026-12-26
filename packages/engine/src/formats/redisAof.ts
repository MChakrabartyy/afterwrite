// Redis append-only file: a list of commands in the Redis protocol. Redis drops a whole
// transaction when its EXEC is missing, so MULTI to EXEC is one unit here too.
import { Budget, join, plural, preview, startsWith } from '../bytes.ts'
import { Scan, unit, UnreadableFile, type Format, type Unit } from '../model.ts'

const [STAR, DOLLAR, HASH, CR, LF] = [42, 36, 35, 13, 10]

type Command = { end: number; count: number; verbAt: number; verbEnd: number }
type Problem = { reason: string; cutOff: boolean }

const isDigit = (byte: number) => byte >= 48 && byte <= 57
const cutOff: Problem = { reason: 'The file ends in the middle of this command.', cutOff: true }
const wrong = (reason: string): Problem => ({ reason, cutOff: false })

/** Read "*3\r\n" or "$12\r\n". */
function readCount(bytes: Uint8Array, at: number, mark: number): { value: number; next: number } | Problem {
  if (at >= bytes.length) return cutOff
  if (bytes[at] !== mark) return wrong(`Expected "${String.fromCharCode(mark)}" here, which starts every ${mark === STAR ? 'command' : 'value'}.`)
  let value = 0
  let p = at + 1
  while (p < bytes.length && isDigit(bytes[p])) {
    value = value * 10 + bytes[p] - 48
    if (value > 0xffffffff) return wrong('A length is too large to be real.')
    p++
  }
  if (p >= bytes.length || (bytes[p] === CR && p + 1 >= bytes.length)) return cutOff
  if (p === at + 1 || bytes[p] !== CR || bytes[p + 1] !== LF) return wrong('A length is not a number followed by a line break.')
  return { value, next: p + 2 }
}

function readCommand(bytes: Uint8Array, at: number, budget?: Budget): Command | Problem {
  const words = readCount(bytes, at, STAR)
  if ('reason' in words) return words
  if (!words.value) return wrong('A command has no words in it.')
  let next = words.next
  let verbAt = 0
  let verbEnd = 0
  for (let i = 0; i < words.value; i++) {
    if (budget && !budget.spend(8)) return cutOff
    const length = readCount(bytes, next, DOLLAR)
    if ('reason' in length) return length
    const end = length.next + length.value
    if (end >= bytes.length || (bytes[end] === CR && end + 1 >= bytes.length)) return cutOff
    if (bytes[end] !== CR || bytes[end + 1] !== LF) return wrong('A value is not the length that Redis recorded for it.')
    if (!i) [verbAt, verbEnd] = [length.next, end]
    next = end + 2
  }
  return { end: next, count: words.value, verbAt, verbEnd }
}

/** The next place where a whole command can be read, or the end of the file. */
function findNext(bytes: Uint8Array, from: number, budget: Budget): number {
  for (let at = bytes.indexOf(STAR, from); at >= 0 && !budget.spent; at = bytes.indexOf(STAR, at + 1)) {
    if (isDigit(bytes[at + 1]) && !('reason' in readCommand(bytes, at, budget))) return at
  }
  return bytes.length
}

const verbOf = (bytes: Uint8Array, c: Command) =>
  c.verbEnd - c.verbAt > 5 ? '' : preview(bytes, c.verbAt, c.verbEnd).toUpperCase()

function scan(bytes: Uint8Array): Scan {
  if (startsWith(bytes, 'REDIS')) {
    throw new UnreadableFile('This file starts with a Redis snapshot (RDB), which Afterwrite cannot read. '
      + 'With Redis 7 or later, open the file whose name ends in .incr.aof instead.')
  }
  const units: Unit[] = []
  let position = 0
  let stopped = false
  let sinceDamage = 0
  const budget = new Budget(bytes)
  let open: { start: number; parts: number } | undefined
  const good = () => (stopped ? 'readable' : 'safe')
  const fail = (u: Unit) => {
    units.push(u)
    stopped = true
    sinceDamage = units.length
  }
  const abandon = (end: number) => {
    if (open) fail(unit(open.start, end, 'unfinished', { parts: open.parts, reason: 'This transaction has no EXEC, so Redis drops all of it.' }))
    open = undefined
  }

  while (position < bytes.length) {
    const start = position
    if (bytes[start] === HASH) {
      // Redis can write timestamps as comments between commands.
      const newline = bytes.indexOf(LF, start)
      if (newline > 0 && bytes[newline - 1] === CR) {
        position = newline + 1
        if (!open) units.push(unit(start, position, good()))
        continue
      }
      if (newline < 0) {
        abandon(start)
        fail(unit(start, bytes.length, 'unfinished', { reason: 'The file ends in the middle of this timestamp.' }))
        break
      }
    }
    const command = readCommand(bytes, start)
    if ('reason' in command) {
      position = findNext(bytes, start + 1, budget)
      abandon(start)
      const torn = command.cutOff && position === bytes.length && !budget.spent
      fail(unit(start, position, torn ? 'unfinished' : 'damaged', { reason: command.reason + budget.note }))
      continue
    }
    position = command.end
    const verb = verbOf(bytes, command)
    if (verb === 'MULTI') {
      if (open) {
        abandon(start)
        units.at(-1)!.status = 'damaged'
        units.at(-1)!.reason = 'Another transaction starts before this one ends.'
      }
      open = { start, parts: 1 }
    } else if (open) {
      open.parts++
      if (verb === 'EXEC') {
        units.push(unit(open.start, position, good(), { parts: open.parts }))
        open = undefined
      }
    } else if (verb === 'EXEC') {
      // The start of this transaction was lost, so the commands before EXEC are only part of it.
      if (stopped) {
        for (const u of units.slice(sinceDamage)) {
          u.status = 'unfinished'
          u.reason = 'Part of a transaction whose beginning was damaged.'
        }
      }
      fail(unit(start, position, stopped ? 'unfinished' : 'damaged', { reason: 'EXEC without the MULTI that should come before it.' }))
    } else {
      units.push(unit(start, position, good()))
    }
  }
  abandon(bytes.length)
  return new Scan('redis-aof', bytes.length, 0, units)
}

export const redisAof: Format = {
  name: 'redis-aof',
  title: 'Redis append-only file',
  unitName: 'command',
  extension: 'aof',
  fileName: /\.aof$/i,
  looksLike(bytes) {
    if (startsWith(bytes, 'REDIS0') || startsWith(bytes, '#TS:')) return true
    const words = readCount(bytes, 0, STAR)
    return 'value' in words && bytes[words.next] === DOLLAR
  },
  scan,
  label(bytes, u) {
    if (u.parts > 1) return `Transaction of ${plural(u.parts - (u.status === 'unfinished' ? 1 : 2), 'command')}`
    const command = readCommand(bytes, u.start)
    if ('reason' in command) return preview(bytes, u.start, u.end, 60)
    const words: string[] = []
    let at = (readCount(bytes, u.start, STAR) as { next: number }).next
    for (let i = 0; i < Math.min(command.count, 4); i++) {
      const length = readCount(bytes, at, DOLLAR) as { value: number; next: number }
      words.push(preview(bytes, length.next, length.next + length.value, 40) || '""')
      at = length.next + length.value + 2
    }
    return words.join(' ') + (command.count > 4 ? ' …' : '')
  },
  rebuild: (bytes, _scan, keep) => join(keep.map((u) => bytes.subarray(u.start, u.end))),
}
