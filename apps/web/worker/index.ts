import { FORMATS } from '@afterwrite/engine'
import type { z } from 'zod'
import { CaseChange, NewCase, showCase, type CaseRow } from './cases.ts'
import { throttleAccount, throttleSignIn, throttleVisitor } from './gate.ts'
import * as keys from './keys.ts'
import { forgetOldCounts, LIMITS, readBody, Refusal, spend, spendRead, tooLarge, usage, type Env } from './limits.ts'
import { forward } from './reader.ts'
import { json, respond } from './respond.ts'

const done = () => new Response(null, { status: 204 })

async function input<T extends z.ZodType>(request: Request, shape: T): Promise<z.infer<T>> {
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder().decode(await readBody(request, LIMITS.jsonBytes)))
  } catch (error) {
    if (error instanceof Refusal) throw error
    throw new Refusal(400, 'not_json', 'The request body is not valid JSON.')
  }
  const result = shape.safeParse(value)
  if (result.success) return result.data
  const [issue] = result.error.issues
  throw new Refusal(400, 'wrong_input', `${issue.path.join('.') || 'Request'}: ${issue.message}`)
}

async function signedIn(env: Env, request: Request, sessionOnly = false): Promise<string> {
  const caller = await keys.callerOf(env, request)
  if (!caller) throw new Refusal(401, 'sign_in', 'Sign in first, or send an API key.')
  if (sessionOnly && caller.by !== 'session') throw new Refusal(403, 'website_only', 'An API key cannot do this. Use Settings on the website.')
  return caller.account
}

/**
 * Reading a file can take longer than the 10 ms that Cloudflare's free plan gives an ordinary
 * Worker, so a Durable Object does it. It only starts once the key and the limits are checked.
 */
async function read(env: Env, request: Request): Promise<Response> {
  const account = await signedIn(env, request)
  if (Number(request.headers.get('content-length')) > LIMITS.fileBytes) throw tooLarge(LIMITS.fileBytes)
  await throttleAccount(env, account)
  await spendRead(env, account)
  return forward(env, request, account)
}

async function mcp(env: Env, request: Request): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed.', { status: 405, headers: { allow: 'POST' } })
  const caller = await keys.callerOf(env, request)
  if (caller?.by !== 'api-key') throw new Refusal(401, 'key_needed', 'This server needs an API key. Create one in Settings on the Afterwrite website.')
  await throttleAccount(env, caller.account)
  return forward(env, request, caller.account)
}

async function ownCase(env: Env, account: string, id: string): Promise<CaseRow> {
  const row = await env.DB.prepare('SELECT * FROM cases WHERE id = ? AND account_id = ?').bind(id, account).first<CaseRow>()
  if (!row) throw new Refusal(404, 'not_found', 'There is no such case.')
  return row
}

type Handler = (env: Env, request: Request, url: URL, id: string) => Promise<Response>

const routes: Record<string, Handler> = {
  'GET /formats': async () => json({
    formats: FORMATS.map((f) => ({ name: f.name, title: f.title, unit: f.unitName })), limits: { fileBytes: LIMITS.fileBytes, readsPerDay: LIMITS.readsPerAccount },
  }),
  'GET /status': async (env) => json({ api: 'ok', database: 'ok', ...await usage(env), readsPerDay: LIMITS.readsPerDay }),

  'POST /inspect': read,
  'POST /recover': read,
  'POST /crash-test': read,

  'POST /accounts': async (env, request) => {
    if (request.headers.get('origin') !== new URL(request.url).origin) throw new Refusal(403, 'website_only', 'Accounts are created on the website.')
    await throttleSignIn(env, request)
    await spend(env, 'accounts', LIMITS.accountsPerDay, 'No more accounts can be created today. The limit starts again at midnight UTC. Everything except saving works without one.')
    await forgetOldCounts(env)
    const accountKey = keys.newAccountKey()
    const id = keys.newId()
    await env.DB.prepare('INSERT INTO accounts (id, key_hash, created_at) VALUES (?, ?, ?)').bind(id, await keys.hash(accountKey), Date.now()).run()
    return json({ accountKey }, 201, { 'set-cookie': await keys.startSession(env, id) })
  },
  'POST /session': async (env, request) => {
    if (request.headers.get('origin') !== new URL(request.url).origin) throw new Refusal(403, 'website_only', 'Sign in on the website.')
    await throttleSignIn(env, request)
    const body = new TextDecoder().decode(await readBody(request, 200))
    const row = await env.DB.prepare('SELECT id FROM accounts WHERE key_hash = ?').bind(await keys.hash(keys.tidyAccountKey(body))).first<{ id: string }>()
    if (!row) throw new Refusal(401, 'wrong_key', 'No account has this key. Check it for a missing or mistyped character.')
    return new Response(null, { status: 204, headers: { 'set-cookie': await keys.startSession(env, row.id) } })
  },
  'GET /session': async (env, request) => json({ signedIn: (await keys.callerOf(env, request))?.by === 'session' }),
  'DELETE /session': async (env, request) => {
    await signedIn(env, request, true)
    await keys.endSession(env, request)
    return new Response(null, { status: 204, headers: { 'set-cookie': keys.endedCookie } })
  },
  'DELETE /account': async (env, request) => {
    await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(await signedIn(env, request, true)).run()
    return new Response(null, { status: 204, headers: { 'set-cookie': keys.endedCookie } })
  },
  'GET /account/export': async (env, request) => {
    const account = await signedIn(env, request, true)
    const [cases, apiKeys] = await env.DB.batch([
      env.DB.prepare('SELECT * FROM cases WHERE account_id = ? ORDER BY created_at').bind(account),
      env.DB.prepare('SELECT name, hint, created_at FROM api_keys WHERE account_id = ? ORDER BY created_at').bind(account),
    ])
    return json({
      cases: (cases.results as unknown as CaseRow[]).map(showCase), apiKeys: apiKeys.results,
    }, 200, { 'content-disposition': 'attachment; filename="afterwrite-export.json"' })
  },

  'GET /keys': async (env, request) => {
    const { results } = await env.DB.prepare('SELECT id, name, hint, created_at AS createdAt FROM api_keys WHERE account_id = ? ORDER BY created_at')
      .bind(await signedIn(env, request, true)).all()
    return json({ keys: results })
  },
  'POST /keys': async (env, request) => {
    const account = await signedIn(env, request, true)
    const name = new TextDecoder().decode(await readBody(request, 400)).trim().slice(0, 60)
    if (!name) throw new Refusal(400, 'wrong_input', 'Give the key a name, so that you can tell it from others later.')
    const key = keys.newApiKey()
    const added = await env.DB.prepare(
      `INSERT INTO api_keys (id, account_id, name, hint, key_hash, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT count(*) FROM api_keys WHERE account_id = ?2) < ?7`,
    ).bind(keys.newId(), account, name, key.slice(-4), await keys.hash(key), Date.now(), LIMITS.keysPerAccount).run()
    if (!added.meta.changes) throw new Refusal(409, 'full', `An account can have ${LIMITS.keysPerAccount} API keys. Remove one first.`)
    return json({ key }, 201)
  },
  'DELETE /keys/:id': async (env, request, _url, id) => {
    await env.DB.prepare('DELETE FROM api_keys WHERE id = ? AND account_id = ?').bind(id, await signedIn(env, request, true)).run()
    return done()
  },

  'GET /cases': async (env, request) => {
    const { results } = await env.DB.prepare('SELECT * FROM cases WHERE account_id = ? ORDER BY created_at DESC').bind(await signedIn(env, request)).all<CaseRow>()
    return json({ cases: results.map(showCase) })
  },
  'POST /cases': async (env, request) => {
    const account = await signedIn(env, request)
    await throttleAccount(env, account)
    const { fileName, fingerprint, report: saved, note } = await input(request, NewCase)
    await spend(env, 'saves', LIMITS.savesPerDay, 'No more cases can be saved today. The limit starts again at midnight UTC.')
    const id = keys.newId()
    const added = await env.DB.prepare(
      `INSERT INTO cases (id, account_id, file_name, size, fingerprint, report, note, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE (SELECT count(*) FROM cases WHERE account_id = ?2) < ?9`,
    ).bind(id, account, fileName, saved.size, fingerprint, JSON.stringify(saved), note, Date.now(), LIMITS.casesPerAccount).run()
    if (!added.meta.changes) throw new Refusal(409, 'full', `An account can hold ${LIMITS.casesPerAccount} cases. Delete one first.`)
    return json(showCase(await ownCase(env, account, id)), 201)
  },
  'GET /cases/:id': async (env, request, _url, id) => json(showCase(await ownCase(env, await signedIn(env, request), id))),
  'PATCH /cases/:id': async (env, request, _url, id) => {
    const account = await signedIn(env, request)
    await throttleAccount(env, account)
    const change = await input(request, CaseChange)
    // Each change touches only its own field, so two at the same moment cannot undo each other.
    await env.DB.prepare(
      `UPDATE cases SET file_name = coalesce(?1, file_name), note = coalesce(?2, note),
         share_token = CASE ?3 WHEN 1 THEN coalesce(share_token, ?4) WHEN 0 THEN NULL ELSE share_token END
       WHERE id = ?5 AND account_id = ?6`,
    ).bind(change.fileName ?? null, change.note ?? null, change.shared === undefined ? null : Number(change.shared), keys.newShareToken(), id, account).run()
    return json(showCase(await ownCase(env, account, id)))
  },
  'DELETE /cases/:id': async (env, request, _url, id) => {
    await env.DB.prepare('DELETE FROM cases WHERE id = ? AND account_id = ?').bind(id, await signedIn(env, request)).run()
    return done()
  },
  'GET /shared/:id': async (env, _request, _url, token) => {
    const row = /^[0-9a-z]{32}$/.test(token)
      ? await env.DB.prepare('SELECT * FROM cases WHERE share_token = ?').bind(token).first<CaseRow>() : null
    if (!row) throw new Refusal(404, 'not_found', 'This link does not work. The report may have been deleted, or sharing was turned off.')
    const { fileName, size, fingerprint, report: saved, note, savedAt } = showCase(row)
    return json({ fileName, size, fingerprint, report: saved, note, savedAt })
  },
}

async function answer(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url)
  // Before anything else, wrong keys and unknown addresses included.
  await throttleVisitor(env, request)
  if (url.pathname === '/mcp') return mcp(env, request)
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const direct = routes[`${request.method} ${path}`]
  if (direct) return direct(env, request, url, '')
  const [, group, id, ...rest] = path.split('/')
  const byId = id && !rest.length && routes[`${request.method} /${group}/:id`]
  if (byId) return byId(env, request, url, id)
  throw new Refusal(404, 'not_found', 'There is nothing at this address. The API is described at /docs/api.')
}

export { Gate } from './gate.ts'
export { Reader } from './reader.ts'

export default {
  async fetch(request, env): Promise<Response> {
    const response = await respond(() => answer(env, request))
    const headers = new Headers(response.headers)
    headers.set('cache-control', 'no-store')
    headers.set('x-content-type-options', 'nosniff')
    headers.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'")
    headers.set('strict-transport-security', 'max-age=31536000')
    return new Response(response.body, { status: response.status, headers })
  },
} satisfies ExportedHandler<Env>
