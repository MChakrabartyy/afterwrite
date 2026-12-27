// Accounts have no name, email or password. One random key opens an account, and only its
// hash is stored. The key has 160 random bits, so a plain SHA-256 is enough: there is
// nothing to guess, unlike with a password that a person made up.
import { LIMITS, Refusal, type Env } from './limits.ts'

const LETTERS = '0123456789abcdefghjkmnpqrstvwxyz' // Without i, l, o and u, which are easy to misread.
const COOKIE = '__Host-afterwrite'

export type Caller = { account: string; by: 'session' | 'api-key' }

function random(length: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (byte) => LETTERS[byte & 31]).join('')
}

export const newId = () => random(16)
export const newShareToken = () => random(32)
export const newAccountKey = () => `aw-${random(32).match(/.{4}/g)!.join('-')}`
export const newApiKey = () => `awk_${random(32)}`

/** Undo what happens when a key is typed by hand: capitals, spaces, missing dashes, look-alikes. */
export function tidyAccountKey(typed: string): string {
  const letters = typed.toLowerCase().replace(/[\s-]/g, '').replace(/^aw/, '').replace(/o/g, '0').replace(/[il]/g, '1')
  if (!/^[0-9a-hjkmnp-tv-z]{32}$/.test(letters)) {
    throw new Refusal(401, 'wrong_key', 'That is not a complete account key. It starts with aw- and has eight groups of four characters.')
  }
  return `aw-${letters.match(/.{4}/g)!.join('-')}`
}

export async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

const sessionCookie = (value: string, seconds: number) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`
export const endedCookie = sessionCookie('', 0)

const tokenFrom = (request: Request) =>
  request.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)

export async function startSession(env: Env, account: string): Promise<string> {
  const token = random(32)
  const seconds = LIMITS.sessionDays * 86_400
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
      .bind(await hash(token), account, Date.now() + seconds * 1000),
    env.DB.prepare(`DELETE FROM sessions WHERE account_id = ?1 AND token_hash NOT IN
      (SELECT token_hash FROM sessions WHERE account_id = ?1 ORDER BY expires_at DESC LIMIT ?2)`)
      .bind(account, LIMITS.sessionsPerAccount),
  ])
  return sessionCookie(token, seconds)
}

export async function endSession(env: Env, request: Request): Promise<void> {
  const token = tokenFrom(request)
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hash(token)).run()
}

/** Who is calling. A key that is not even shaped like one is turned away without asking the database. */
export async function callerOf(env: Env, request: Request): Promise<Caller | undefined> {
  const bearer = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  if (bearer !== undefined) {
    const row = /^awk_[0-9a-hjkmnp-tv-z]{32}$/.test(bearer)
      ? await env.DB.prepare('SELECT account_id FROM api_keys WHERE key_hash = ?').bind(await hash(bearer)).first<{ account_id: string }>()
      : null
    if (!row) throw new Refusal(401, 'wrong_key', 'This API key does not exist or was removed.')
    return { account: row.account_id, by: 'api-key' }
  }
  const token = tokenFrom(request)
  if (!token || !/^[0-9a-z]{32}$/.test(token)) return undefined
  // Another site must not be able to act with this visitor's cookie.
  if (request.method !== 'GET' && request.headers.get('origin') !== new URL(request.url).origin) {
    throw new Refusal(403, 'wrong_origin', 'This request did not come from the Afterwrite website.')
  }
  const row = await env.DB.prepare('SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(await hash(token), Date.now()).first<{ account_id: string }>()
  return row ? { account: row.account_id, by: 'session' } : undefined
}
