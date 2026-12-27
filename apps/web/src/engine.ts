import { useSyncExternalStore } from 'react'
import type { Actions, Opened } from './engine.worker.ts'
import { SAMPLES } from './samples.ts'

/** Larger files are better read by the command line version, which is not held to a browser tab's memory. */
const MOST_BYTES = 512 * 1024 * 1024

let worker: Worker | undefined
let lastId = 0
const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>()

/** Ask the engine to do something. It answers in order. */
export function ask<A extends keyof Actions>(action: A, ...input: Parameters<Actions[A]>): Promise<Awaited<ReturnType<Actions[A]>>> {
  if (!worker) {
    worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      const call = waiting.get(data.id)
      waiting.delete(data.id)
      if (data.error) call?.reject(new Error(data.error))
      else call?.resolve(data.value as never)
    }
    worker.onerror = () => {
      for (const { reject } of waiting.values()) reject(new Error('The reader stopped working. Reload the page and try again.'))
      waiting.clear()
      worker = undefined
    }
  }
  const id = ++lastId
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    worker!.postMessage({ id, action, input })
  })
}

export type OpenFile = Opened & { state: 'ready'; name: string; sample?: string }
type Store = { state: 'none' } | { state: 'reading'; name: string; sample?: string } | { state: 'failed'; name: string; message: string } | OpenFile

const none: Store = { state: 'none' }
let store: Store = none
const listeners = new Set<() => void>()
const set = (next: Store) => {
  store = next
  for (const listener of listeners) listener()
}

export const useOpenFile = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener) }, () => store, () => none,
)

let turn = 0
async function read(name: string, source: () => Promise<Blob>, sample?: string) {
  const mine = ++turn
  set({ state: 'reading', name, sample })
  try {
    const opened = await ask('open', await source(), name)
    if (mine === turn) set({ state: 'ready', name, sample, ...opened })
  } catch (error) {
    if (mine === turn) set({ state: 'failed', name, message: (error as Error).message })
  }
}

export const openFile = (file: File) => read(file.name, async () => {
  if (file.size > MOST_BYTES) throw new Error('This file is larger than 512 MB, which is more than a browser tab can hold. Use the command line version for it.')
  return file
})

export async function fetchSample(file: string): Promise<Blob> {
  const response = await fetch(`/samples/${file}`)
  if (!response.ok) throw new Error('The example could not be loaded. Check your connection and try again.')
  return response.blob()
}

export const openSample = (file: string) => read(file, () => {
  if (!SAMPLES.some((s) => s.file === file)) throw new Error('There is no example with this name.')
  return fetchSample(file)
}, file)

export const closeFile = () => { turn++; set(none) }

export function download(bytes: BlobPart, name: string) {
  const url = URL.createObjectURL(new Blob([bytes]))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
