/** Real files, written by the real programs and then damaged. scripts/make-samples.ts makes them. */
export const SAMPLES = [
  { file: 'orders.db-wal', title: 'SQLite', story: 'A shop database whose disk lost part of one page' },
  { file: 'jobs.aof', title: 'Redis', story: 'A job queue whose server lost power during a command' },
  { file: 'training.jsonl', title: 'JSON Lines', story: 'A training run with a stretch of zeros where lines should be' },
  { file: 'payments.awlog', title: 'Afterwrite log', story: 'A payment log whose program was killed while writing' },
] as const
