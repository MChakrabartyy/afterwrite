import { DurableObject } from 'cloudflare:workers'
import { LIMITS, Refusal, visitor, type Env } from './limits.ts'

const MINUTE = 60_000

/**
 * Counts one caller's requests per minute. Each caller has one Gate for the whole world, so the count
 * is exact. Cloudflare's rate limit binding counts in each running copy of the Worker instead, and
 * on the live site it let three times the limit through.
 *
 * Counts stay in memory: Cloudflare only clears an object that has been quiet for a while.
 */
export class Gate extends DurableObject {
  #counts = new Map<string, { count: number; until: number }>()

  /** Milliseconds to wait, or 0 if the request may go ahead. */
  take(what: string, most: number): number {
    const now = Date.now()
    let entry = this.#counts.get(what)
    if (!entry || entry.until <= now) this.#counts.set(what, entry = { count: 0, until: now + MINUTE })
    if (entry.count >= most) return entry.until - now
    entry.count++
    return 0
  }
}

/** Callers this copy of the Worker already knows to refuse, so a flood does not reach their Gate. */
const refused = new Map<string, number>()
const MOST_REMEMBERED = 10_000

async function mayPass(gates: DurableObjectNamespace<Gate>, caller: string, what: string, most: number): Promise<boolean> {
  const key = `${what} ${caller}`
  const until = refused.get(key)
  if (until !== undefined) {
    if (until > Date.now()) return false
    refused.delete(key)
  }
  const wait = await gates.get(gates.idFromName(caller)).take(what, most)
  if (wait === 0) return true
  if (refused.size >= MOST_REMEMBERED) refused.clear()
  refused.set(key, Date.now() + wait)
  return false
}

async function throttle(env: Env, caller: string, what: string, most: number): Promise<void> {
  if (!await mayPass(env.GATE, caller, what, most)) throw new Refusal(429, 'too_many_requests', 'Too many requests. Wait a minute, then try again.')
}
export const throttleVisitor = (env: Env, request: Request) => throttle(env, `visitor ${visitor(request)}`, 'any', LIMITS.perVisitor)
export const throttleSignIn = (env: Env, request: Request) => throttle(env, `visitor ${visitor(request)}`, 'sign-in', LIMITS.perSignIn)
export const throttleAccount = (env: Env, account: string) => throttle(env, `account ${account}`, 'any', LIMITS.perAccount)
