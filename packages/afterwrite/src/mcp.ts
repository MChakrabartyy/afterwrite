import { createServer } from '@afterwrite/tools'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'
import { nameOf, readFile, writeNew } from './files.ts'

/** An MCP server for one person's own computer. Files are read from its disk and go nowhere else. */
export function serveLocal(): void {
  serveStdio(() => createServer({
    about: 'Afterwrite reads logs left behind by a crash (SQLite, Redis, JSON Lines, Afterwrite) from this computer. It never changes the original file.',
    source: { path: z.string().min(1).describe('The path of the log, such as /srv/app/orders.db-wal.') },
    open: ({ path }) => ({ bytes: readFile(path), name: nameOf(path) }),
    target: {
      output: z.string().min(1).describe('The path of the new file. It must not exist yet.'),
      database: z.string().optional().describe('For a SQLite log: the database next to it. The new file is then a complete database.'),
    },
    readDatabase: ({ database }) => (database ? readFile(database as string) : undefined),
    save: ({ bytes }, { output }) => {
      writeNew(output, bytes)
      return { savedTo: output }
    },
    recoverHint: 'It is written to a new file. The original is never changed, and an existing file is never replaced.',
  }))
}
