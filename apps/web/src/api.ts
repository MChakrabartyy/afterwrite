import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { Case } from '../worker/cases.ts'

export type { Case }
export type Shared = Omit<Case, 'id' | 'shareToken'>
export type ApiKey = { id: string; name: string; hint: string; createdAt: number }

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T = void>(method: string, path: string, body?: string | object): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, { method, body: typeof body === 'object' ? JSON.stringify(body) : body })
  } catch {
    throw new ApiError(0, 'Afterwrite could not be reached. Check your connection and try again.')
  }
  if (response.status === 204) return undefined as T
  const answer = await response.json().catch(() => undefined) as { error?: { message?: string } } | undefined
  if (response.status === 401 && path !== '/session') setSignedIn(false)
  if (!response.ok) throw new ApiError(response.status, answer?.error?.message ?? 'Something went wrong. Try again in a minute.')
  return answer as T
}

/** Load something when a page opens. `path` is undefined while the page does not know what to load yet. */
export function useApi<T>(path: string | undefined) {
  const [result, setResult] = useState<{ data?: T; error?: ApiError }>({})
  const load = useCallback(async () => {
    if (!path) return
    try {
      setResult({ data: await api<T>('GET', path) })
    } catch (error) {
      setResult({ error: error as ApiError })
    }
  }, [path])
  useEffect(() => { void load() }, [load])
  return { ...result, reload: load, set: (data: T) => setResult({ data }) }
}

/** Says only that this browser has signed in before, so that other visitors never have to ask the server. */
const MARK = 'afterwrite-signed-in'

/** undefined until it is known. */
let signedIn: boolean | undefined
let asked = false
const listeners = new Set<() => void>()
function show(value: boolean) {
  asked = true
  signedIn = value
  for (const listener of listeners) listener()
}
export function setSignedIn(value: boolean) {
  if (value) localStorage.setItem(MARK, 'yes')
  else localStorage.removeItem(MARK)
  show(value)
}
export function useSignedIn() {
  const value = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => signedIn, () => undefined)
  useEffect(() => {
    if (asked) return
    if (!localStorage.getItem(MARK)) return show(false)
    asked = true
    // Someone can sign in while this is on its way, and then the answer is about the session before.
    api<{ signedIn: boolean }>('GET', '/session').then(
      (s) => { if (signedIn === undefined) setSignedIn(s.signedIn) },
      () => { if (signedIn === undefined) show(false) },
    )
  }, [])
  return value
}
