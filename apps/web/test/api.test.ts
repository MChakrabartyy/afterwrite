import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { fingerprint, inspect, report } from '@afterwrite/engine'
import { forSaving } from '../worker/cases.ts'
import { LIMITS } from '../worker/limits.ts'
import { startServer } from './server.ts'

let server: Awaited<ReturnType<typeof startServer>>
let api: string
beforeAll(async () => {
  server = await startServer(8931)
  api = `${server.origin}/api/v1`
}, 60_000)
afterAll(() => server?.stop())

let address = 0
/** Each visitor has an own address, so that one test does not use up the limit of the next. */
function visitor() {
  const ip = `203.0.113.${++address}`
  let cookie = ''
  return async (path: string, init: RequestInit & { from?: string | null } = {}) => {
    const { from = server.origin, ...rest } = init
    const headers = new Headers(rest.headers)
    headers.set('cf-connecting-ip', ip)
    if (from) headers.set('origin', from)
    if (cookie && !headers.has('authorization')) headers.set('cookie', cookie)
    const response = await fetch(path.startsWith('/mcp') ? server.origin + path : api + path, { ...rest, headers })
    const set = response.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    return response
  }
}
const sample = (name: string) => new Uint8Array(readFileSync(join(import.meta.dirname, '../public/samples', name)))
const text = (value: string) => new TextEncoder().encode(value)

async function member() {
  const call = visitor()
  const { accountKey } = await (await call('/accounts', { method: 'POST' })).json() as { accountKey: string }
  const { key } = await (await call('/keys', { method: 'POST', body: 'Test' })).json() as { key: string }
  return { call, accountKey, key, bearer: { authorization: `Bearer ${key}` } }
}

async function newCase(name = 'orders.db-wal') {
  const bytes = sample('orders.db-wal')
  return JSON.stringify({ fileName: name, fingerprint: await fingerprint(bytes), report: forSaving(report(bytes, inspect(bytes, { name }))) })
}

test('no file is read without a key', async () => {
  const call = visitor()
  for (const path of ['/inspect', '/recover', '/crash-test']) {
    expect((await call(path, { method: 'POST', body: sample('jobs.aof') })).status).toBe(401)
    expect((await call(path, { method: 'POST', body: 'x', headers: { authorization: 'Bearer awk_nope' } })).status).toBe(401)
  }
  expect((await call('/mcp', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(401)
  expect(server.sql("SELECT count(*) AS n FROM daily WHERE what LIKE 'reads%'")).toEqual([{ n: 0 }])
})

test('the API gives the same answers as the engine', async () => {
  const { call, bearer } = await member()
  const bytes = sample('orders.db-wal')
  const answer = await call('/inspect?name=orders.db-wal', { method: 'POST', body: bytes, headers: bearer })
  expect(answer.status).toBe(200)
  expect(await answer.json()).toMatchObject({ file: 'orders.db-wal', verdict: 'damage_inside', safeEnd: 275656, counts: { safe: 52, damaged: 1, readable: 11 } })

  const strict = await call('/recover', { method: 'POST', body: bytes, headers: bearer })
  expect(strict.headers.get('afterwrite-kept')).toBe('52')
  expect(inspect(new Uint8Array(await strict.arrayBuffer()))).toMatchObject({ verdict: 'clean' })
  const salvaged = await call('/recover?salvage=true', { method: 'POST', body: bytes, headers: bearer })
  expect(salvaged.headers.get('afterwrite-kept')).toBe('63')

  const cut = await call('/crash-test?cut=100000', { method: 'POST', body: bytes, headers: bearer })
  expect(await cut.json()).toMatchObject({ cut: 100000, total: 52 })
})

test('nobody can choose the account that reads a file', async () => {
  const [one, other] = [await member(), await member()]
  await one.call('/inspect?name=a.jsonl', { method: 'POST', body: '{"a":1}\n', headers: { ...one.bearer, 'afterwrite-account': 'someone' } })
  expect(server.sql("SELECT count(*) AS n FROM daily WHERE what = 'reads:someone'")).toEqual([{ n: 0 }])
  expect((await visitor()('/inspect', { method: 'POST', body: 'x', headers: { 'afterwrite-account': 'someone' } })).status).toBe(401)
  expect(other.key).not.toBe(one.key)
})

test('files that are too large, unknown or empty get a clear refusal', async () => {
  const { call, bearer } = await member()
  const send = async (body: Uint8Array<ArrayBuffer>, query = '') => {
    const r = await call(`/inspect${query}`, { method: 'POST', body, headers: bearer })
    return [r.status, ((await r.json()) as any).error.code]
  }
  expect(await send(new Uint8Array(LIMITS.fileBytes + 1))).toEqual([413, 'too_large'])
  expect(await send(text('hello'))).toEqual([422, 'unreadable_file'])
  expect(await send(new Uint8Array())).toEqual([422, 'unreadable_file'])
  expect(await send(text('{}'), '?format=nope')).toEqual([422, 'unreadable_file'])
})

test('an account opens again with its key, however it is typed, and only with its key', async () => {
  const { accountKey } = await member()
  const call = visitor()
  expect(await (await call('/session')).json()).toEqual({ signedIn: false })
  expect((await call('/session', { method: 'POST', body: `aw-${'0000-'.repeat(8).slice(0, -1)}` })).status).toBe(401)
  expect((await call('/session', { method: 'POST', body: ` ${accountKey.toUpperCase().replaceAll('-', ' ')} ` })).status).toBe(204)
  expect(await (await call('/session')).json()).toEqual({ signedIn: true })
  await call('/session', { method: 'DELETE' })
  expect(await (await call('/session')).json()).toEqual({ signedIn: false })
})

test('neither keys nor sessions are stored in a form that opens anything', async () => {
  const { accountKey, key } = await member()
  const everything = JSON.stringify([server.sql('SELECT * FROM accounts'), server.sql('SELECT * FROM api_keys'), server.sql('SELECT * FROM sessions')])
  expect(everything).not.toContain(accountKey)
  expect(everything).not.toContain(key)
})

test('another site cannot act for someone who is signed in', async () => {
  const { call } = await member()
  for (const from of ['https://evil.example', null]) {
    expect((await call('/account', { method: 'DELETE', from })).status).toBe(403)
    expect((await call('/accounts', { method: 'POST', from })).status).toBe(403)
  }
  expect(await (await call('/session')).json()).toEqual({ signedIn: true })
})

test('a case can be saved, changed, shared and deleted, and quotes from the file are not kept', async () => {
  const { call } = await member()
  const body = JSON.parse(await newCase())
  body.report.stop.label = 'customer secret'
  const saved = await (await call('/cases', { method: 'POST', body: JSON.stringify(body) })).json() as any
  expect(saved).toMatchObject({ fileName: 'orders.db-wal', shareToken: null, note: '' })
  expect(JSON.stringify(server.sql('SELECT report FROM cases'))).not.toContain('customer secret')

  const shared = await (await call(`/cases/${saved.id}`, { method: 'PATCH', body: JSON.stringify({ note: 'Disk replaced', shared: true }) })).json() as any
  const stranger = visitor()
  const seen = await (await stranger(`/shared/${shared.shareToken}`)).json() as any
  expect(seen).toMatchObject({ fileName: 'orders.db-wal', note: 'Disk replaced' })
  expect(seen.id).toBeUndefined()
  await call(`/cases/${saved.id}`, { method: 'PATCH', body: JSON.stringify({ shared: false }) })
  expect((await stranger(`/shared/${shared.shareToken}`)).status).toBe(404)

  await call(`/cases/${saved.id}`, { method: 'DELETE' })
  expect(await (await call('/cases')).json()).toEqual({ cases: [] })
})

test('a note and a share link made at the same moment are both kept', async () => {
  const { call } = await member()
  const { id } = await (await call('/cases', { method: 'POST', body: await newCase() })).json() as any
  const change = (body: object) => call(`/cases/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
  for (let round = 1; round <= 3; round++) {
    // Several at once, so that they overlap inside the server.
    await Promise.all([change({ shared: true }), change({ shared: true }), change({ note: `Note ${round}` }), change({ shared: true }), change({ shared: true }), change({ shared: true })])
    expect(await (await call(`/cases/${id}`)).json()).toMatchObject({ note: `Note ${round}`, shareToken: expect.any(String) })
  }
})

test('one account cannot see, change or delete the case of another', async () => {
  const [mine, other] = [await member(), await member()]
  const { id } = await (await mine.call('/cases', { method: 'POST', body: await newCase() })).json() as any
  expect((await other.call(`/cases/${id}`)).status).toBe(404)
  expect((await other.call(`/cases/${id}`, { method: 'PATCH', body: '{"note":"x"}' })).status).toBe(404)
  await other.call(`/cases/${id}`, { method: 'DELETE' })
  expect((await mine.call(`/cases/${id}`)).status).toBe(200)
})

test('an API key cannot manage the account, and stops working once it is removed', async () => {
  const { call, bearer } = await member()
  for (const [method, path] of [['GET', '/keys'], ['POST', '/keys'], ['DELETE', '/account'], ['GET', '/account/export']]) {
    expect((await call(path, { method, headers: bearer })).status).toBe(403)
  }
  const { keys: [key] } = await (await call('/keys')).json() as any
  await call(`/keys/${key.id}`, { method: 'DELETE' })
  expect((await call('/cases', { headers: bearer })).status).toBe(401)
})

test('deleting an account removes everything that belongs to it', async () => {
  const { call } = await member()
  await call('/cases', { method: 'POST', body: await newCase('gone.db-wal') })
  expect((await call('/account', { method: 'DELETE' })).status).toBe(204)
  expect(server.sql("SELECT count(*) AS n FROM cases WHERE file_name = 'gone.db-wal'")).toEqual([{ n: 0 }])
  expect(server.sql('SELECT count(*) AS n FROM sessions WHERE account_id NOT IN (SELECT id FROM accounts)')).toEqual([{ n: 0 }])
})

test('the number of keys and cases in an account is limited', async () => {
  const { call } = await member()
  for (let i = 1; i < LIMITS.keysPerAccount; i++) expect((await call('/keys', { method: 'POST', body: `Key ${i}` })).status).toBe(201)
  expect((await call('/keys', { method: 'POST', body: 'One too many' })).status).toBe(409)
  await call('/cases', { method: 'POST', body: await newCase('full.db-wal') })
  server.sql(`WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n WHERE i < ${LIMITS.casesPerAccount})
    INSERT INTO cases SELECT 'fill' || i, account_id, file_name, size, fingerprint, report, note, NULL, created_at FROM cases, n WHERE file_name = 'full.db-wal'`)
  expect((await call('/cases', { method: 'POST', body: await newCase() })).status).toBe(409)
})

test('a visitor who sends too many requests is stopped, with wrong keys and unknown addresses too', async () => {
  for (const path of ['/status', '/nothing', '/cases']) {
    const call = visitor()
    const codes = await Promise.all(Array.from({ length: 90 }, async () => (await call(path, { headers: { authorization: 'Bearer awk_wrong' } })).status))
    expect(codes.filter((code) => code !== 429), path).toHaveLength(LIMITS.perVisitor)
  }
})

test('one address can only create a few accounts a minute', async () => {
  const call = visitor()
  const codes = await Promise.all(Array.from({ length: 12 }, async () => (await call('/accounts', { method: 'POST' })).status))
  expect(codes.filter((code) => code === 201)).toHaveLength(LIMITS.perSignIn)
  expect((await call('/session', { method: 'POST', body: 'a guess' })).status).toBe(429)
})

test('a pause does not start a new count, although Cloudflare clears the memory', { timeout: 40_000 }, async () => {
  const call = visitor()
  const guess = async () => (await call('/session', { method: 'POST', body: 'a guess' })).status
  for (let i = 0; i < LIMITS.perSignIn - 1; i++) expect(await guess()).toBe(401)
  await new Promise((resolve) => setTimeout(resolve, 12_000))
  expect([await guess(), await guess()]).toEqual([401, 429])
})

test('one account can only make so many requests a minute, from any number of addresses', async () => {
  const { bearer } = await member()
  const codes = await Promise.all(Array.from({ length: 45 }, async () => (await visitor()('/mcp', {
    method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', headers: { ...bearer, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  })).status))
  expect(codes.filter((code) => code === 200)).toHaveLength(LIMITS.perAccount)
  expect(codes.filter((code) => code === 429)).toHaveLength(45 - LIMITS.perAccount)
})

test('the hosted MCP server works with the official client, and needs a key', async () => {
  const { bearer } = await member()
  const connect = async (headers: Record<string, string>) => {
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', server.origin), { requestInit: { headers: { ...headers, 'cf-connecting-ip': '198.51.100.7' } } }))
    return client
  }
  await expect(connect({})).rejects.toThrow()
  const client = await connect(bearer)
  expect((await client.listTools()).tools).toHaveLength(5)
  const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args }) as Promise<any>
  expect((await call('inspect_log', { sample: 'orders.db-wal' })).structuredContent).toMatchObject({ verdict: 'damage_inside', counts: { safe: 52 } })
  expect((await call('recover_log', { text: '{"a":1}\n{"a"', name: 'x.jsonl' })).structuredContent).toMatchObject({ kept: 1, text: '{"a":1}\n' })
  expect(await call('inspect_log', {})).toMatchObject({ isError: true })
  expect(await call('inspect_log', { base64: '***' })).toMatchObject({ isError: true })
  await client.close()
})

// These two use up the limits of the whole service, so they come last.
test('an account stops at its own daily limit', async () => {
  const { call, bearer } = await member()
  await call('/inspect?name=a.jsonl', { method: 'POST', body: '{"a":1}\n', headers: bearer })
  server.sql(`UPDATE daily SET count = ${LIMITS.readsPerAccount} WHERE what LIKE 'reads:%'`)
  const refused = await call('/inspect?name=a.jsonl', { method: 'POST', body: '{"a":1}\n', headers: bearer })
  expect(refused.status).toBe(429)
  expect(await refused.json()).toMatchObject({ error: { code: 'daily_limit', message: expect.stringContaining('This account') } })
})

test('the whole service stops at its daily totals', async () => {
  const { call, bearer } = await member()
  server.sql(`UPDATE daily SET count = ${LIMITS.readsPerDay} WHERE what = 'reads'`)
  expect((await call('/inspect?name=a.jsonl', { method: 'POST', body: '{"a":1}\n', headers: bearer })).status).toBe(429)
  expect(await (await call('/status')).json()).toMatchObject({ readsLeft: 0 })
  server.sql(`UPDATE daily SET count = ${LIMITS.accountsPerDay} WHERE what = 'accounts'`)
  expect((await visitor()('/accounts', { method: 'POST' })).status).toBe(429)
})
