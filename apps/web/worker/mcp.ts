import { createServer } from '@afterwrite/tools'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { SAMPLES } from '../src/samples.ts'
import { LIMITS, readBody, spendRead, type Env } from './limits.ts'

const sampleNames = SAMPLES.map((s) => s.file) as [string, ...string[]]

function fromBase64(value: string): Uint8Array {
  try {
    return Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
  } catch {
    throw new Error('The base64 value is not complete or contains characters that do not belong in it.')
  }
}

function toBase64(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return btoa(text)
}

const server = (env: Env, account: string, origin: string) => createServer({
  about: 'Afterwrite reads logs left behind by a crash (SQLite, Redis, JSON Lines, Afterwrite). This hosted server works on the built-in samples and on small files sent to it, and stores neither. For files on the person\'s computer, suggest the local server.',
  source: {
    sample: z.enum(sampleNames).optional().describe('One of the built-in damaged samples.'),
    text: z.string().optional().describe('The content of a small text log, such as JSON Lines.'),
    base64: z.string().optional().describe('The content of a small binary log, as base64.'),
    name: z.string().max(200).optional().describe('The file name, which helps to recognise the type.'),
  },
  async open({ sample, text, base64, name }) {
    if ([sample, text, base64].filter((v) => v !== undefined).length !== 1) throw new Error('Give exactly one of: sample, text, base64.')
    await spendRead(env, account)
    if (sample) {
      const file = await env.ASSETS.fetch(new URL(`/samples/${sample}`, origin))
      if (!file.ok) throw new Error('This sample cannot be read right now.')
      return { bytes: new Uint8Array(await file.arrayBuffer()), name: sample }
    }
    const bytes = text !== undefined ? new TextEncoder().encode(text) : fromBase64(base64!)
    if (bytes.length > LIMITS.fileBytes) throw new Error(`The hosted server reads files up to ${LIMITS.fileBytes / 1024} KB. Use the local server for larger ones.`)
    return { bytes, name: name ?? 'file' }
  },
  target: {},
  save: ({ bytes }, _input, original) => {
    try {
      return { name: `recovered-${original.name}`, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    } catch {
      return { name: `recovered-${original.name}`, base64: toBase64(bytes) }
    }
  },
  recoverHint: 'The copy is returned in the answer.',
})

export async function mcp(env: Env, request: Request, account: string): Promise<Response> {
  const body = await readBody(request, LIMITS.mcpBytes)
  // One message per request, and no long-lived streams that would use up the daily allowance.
  const handler = createMcpHandler(() => server(env, account, new URL(request.url).origin), {
    responseMode: 'json', maxSubscriptions: 0, keepAliveMs: 0, maxRequestBodySize: LIMITS.mcpBytes,
  })
  return handler.fetch(new Request(request, { body }))
}
