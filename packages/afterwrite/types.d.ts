export interface LogRecord {
  number: number
  data: Uint8Array
}

export interface Trimmed {
  /** How many bytes of an unfinished write were taken off the end. */
  bytes: number
  /** Where those bytes were saved before the log was shortened. */
  savedTo: string
  reason: string
}

export interface Log {
  /** Set when the log ended in an unfinished write and was repaired while opening. */
  readonly recovered?: Trimmed
  /** Save one record and return its number. When this returns, the record is on the disk. */
  append(data: string | Uint8Array): number
  /** Every record, oldest first. */
  records(): Generator<LogRecord>
  /** Forget every record with a number below `number`. The rest keep their numbers. */
  dropBefore(number: number): void
  close(): void
}

export function openLog(name: string): Log
