// Every limit in one place. The service uses free plans without a payment card, so
// reaching a limit pauses it until the next day and can never cost anything.
export const LIMITS = {
  /** Largest file the API reads. Larger ones go through the website, which reads them in the browser. */
  fileBytes: 512 * 1024,
  jsonBytes: 48 * 1024,
  mcpBytes: 1024 * 1024,
  /** Files read by the API and the MCP server per UTC day, for everyone together and for one account. */
  readsPerDay: 5000,
  readsPerAccount: 300,
  /** Accounts and saved cases created per UTC day, for everyone together. */
  accountsPerDay: 200,
  savesPerDay: 1000,
  casesPerAccount: 50,
  keysPerAccount: 5,
  sessionsPerAccount: 10,
  sessionDays: 30,
} as const

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  READER: DurableObjectNamespace
  PER_VISITOR: RateLimit
  PER_SIGNUP: RateLimit
  PER_ACCOUNT: RateLimit
}

/** A problem the caller can act on. */
export class Refusal extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** The address Cloudflare saw. Visitors can fake x-forwarded-for, so it is never read. */
export function visitor(request: Request): string {
  const address = request.headers.get('cf-connecting-ip') ?? 'unknown'
  // One home or phone gets a whole /64 of IPv6 addresses, so the limit covers all of it.
  if (!address.includes(':')) return address
  const [head, tail] = address.split('::')
  const start = head ? head.split(':') : []
  const end = tail ? tail.split(':') : []
  const full = address.includes('::') ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end] : start
  return full.slice(0, 4).join(':')
}

export async function throttle(limit: RateLimit, key: string): Promise<void> {
  const { success } = await limit.limit({ key })
  if (!success) throw new Refusal(429, 'too_many_requests', 'Too many requests. Wait a minute, then try again.')
}

const today = () => new Date().toISOString().slice(0, 10)

/** Count one use, unless the day's limit is reached. One statement, so requests cannot slip past together. */
export async function spend(env: Env, what: string, most: number, message: string): Promise<void> {
  const row = await env.DB.prepare(
    `INSERT INTO daily (day, what, count) VALUES (?1, ?2, 1)
     ON CONFLICT (day, what) DO UPDATE SET count = count + 1 WHERE count < ?3 RETURNING count`,
  ).bind(today(), what, most).first()
  if (!row) throw new Refusal(429, 'daily_limit', message)
}

/** Allow one file to be read by the server. The account's own limit goes first, so one account cannot use up the total. */
export async function spendRead(env: Env, account: string): Promise<void> {
  await throttle(env.PER_ACCOUNT, account)
  await spend(env, `reads:${account}`, LIMITS.readsPerAccount, `This account has read ${LIMITS.readsPerAccount} files today. The limit starts again at midnight UTC. The website and the command line have no limit.`)
  await spend(env, 'reads', LIMITS.readsPerDay, 'Afterwrite has reached its daily limit for the API. It starts again at midnight UTC. The website and the command line still work.')
}

export async function usage(env: Env): Promise<{ readsLeft: number }> {
  const row = await env.DB.prepare("SELECT count FROM daily WHERE day = ? AND what = 'reads'").bind(today()).first<{ count: number }>()
  return { readsLeft: LIMITS.readsPerDay - (row?.count ?? 0) }
}

export async function forgetOldCounts(env: Env): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM daily WHERE day < ?').bind(today()),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
  ])
}

export const tooLarge = (most: number) => new Refusal(413, 'too_large',
  `That is more than ${most / 1024} KB, the most this address accepts. The website and the command line read larger files on your own computer.`)

/** Read a request body, and stop as soon as it is larger than allowed. */
export async function readBody(request: Request, most: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get('content-length')) > most) throw tooLarge(most)
  const chunks: Uint8Array[] = []
  let size = 0
  if (request.body) {
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length
      if (size > most) throw tooLarge(most)
      chunks.push(chunk)
    }
  }
  const body = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    body.set(chunk, at)
    at += chunk.length
  }
  return body
}
