import { DurableObject } from 'cloudflare:workers'
import { LIMITS, Refusal, visitor, type Env } from './limits.ts'

const MINUTE = 60_000
type Count = { count: number; until: number }

/**
 * Counts one caller's requests per minute. Each caller has one Gate for the whole world, so the count
 * is exact. Cloudflare's rate limit binding counts in each running copy of the Worker instead, and
 * on the live site it let three times the limit through.
 *
 * Counts are stored, because Cloudflare clears the memory of an object that is quiet for ten seconds.
 * They are deleted when the minute ends.
 */
export class Gate extends DurableObject {
  /** Milliseconds to wait, or 0 if the request may go ahead. */
  async take(what: string, most: number): Promise<number> {
    const now = Date.now()
    const stored = this.ctx.storage.kv.get<Count>(what)
    const { count, until } = stored && stored.until > now ? stored : { count: 0, until: now + MINUTE }
    if (count >= most) return until - now
    this.ctx.storage.kv.put(what, { count: count + 1, until })
    if (count === 0) await this.ctx.storage.setAlarm(until)
    return 0
  }

  /** The alarm is moved each time a count starts, so by now every count has ended. */
  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll()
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
