import { UnreadableFile } from '@afterwrite/engine'
import { Refusal } from './limits.ts'

export const json = (value: unknown, status = 200, headers: HeadersInit = {}) => Response.json(value, { status, headers })

/** Run a request, and turn every problem into an answer that says what to do. */
export async function respond(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof Refusal) {
      return json({ error: { code: error.code, message: error.message } }, error.status, error.status === 429 ? { 'retry-after': '60' } : {})
    }
    if (error instanceof UnreadableFile) return json({ error: { code: 'unreadable_file', message: error.message } }, 422)
    console.error(error)
    return json({ error: { code: 'server_error', message: 'Something went wrong on our side. Nothing was saved. Please try again.' } }, 500)
  }
}
