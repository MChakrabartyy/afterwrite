// Appends until it is killed, and prints each number only once the log says it is saved.
import { writeSync } from 'node:fs'
import { openLog } from '../src/log.ts'

const log = openLog(process.argv[2])
for (let i = 1; ; i++) writeSync(1, `${log.append(`record ${i}`)}\n`)
