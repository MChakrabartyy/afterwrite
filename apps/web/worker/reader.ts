import { DurableObject } from 'cloudflare:workers'
import { crashAt, crashSteps, formatOf, inspect, recover, report } from '@afterwrite/engine'
import { LIMITS, readBody, Refusal, type Env } from './limits.ts'
import { mcp } from './mcp.ts'
import { json, respond } from './respond.ts'

const ACCOUNT = 'afterwrite-account'

/** Hand a request that has been checked to the account's own reader. */
export function forward(env: Env, request: Request, account: string): Promise<Response> {
  const checked = new Request(request)
  checked.headers.set(ACCOUNT, account)
  return env.READER.get(env.READER.idFromName(account)).fetch(checked)
}

/** Reads files in memory and keeps nothing. Only the Worker can reach it, never the internet. */
export class Reader extends DurableObject<Env> {
  override fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    return respond(() => (url.pathname === '/mcp' ? mcp(this.env, request, request.headers.get(ACCOUNT)!) : readFile(request, url)))
  }
}

async function readFile(request: Request, url: URL): Promise<Response> {
  const bytes = await readBody(request, LIMITS.fileBytes)
  const name = (url.searchParams.get('name') ?? 'file').slice(0, 200)
  const format = url.searchParams.get('format')
  const scan = inspect(bytes, { name, format: format ? formatOf(format).name : undefined })
  switch (url.pathname.split('/').at(-1)) {
    case 'inspect': return json({ file: name, ...report(bytes, scan) })
    case 'recover': {
      const result = recover(bytes, scan, { salvage: url.searchParams.get('salvage') === 'true' })
      return new Response(result.bytes, {
        headers: {
          'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="recovered"',
          'afterwrite-kept': String(result.kept), 'afterwrite-dropped': String(result.dropped),
        },
      })
    }
    default: {
      const cut = url.searchParams.get('cut')
      if (cut === null) return json({ file: name, size: scan.size, total: scan.count('safe'), steps: crashSteps(scan) })
      if (!/^\d{1,15}$/.test(cut)) throw new Refusal(400, 'wrong_input', 'cut needs a whole number of bytes.')
      return json({ file: name, ...crashAt(scan, Number(cut)) })
    }
  }
}
