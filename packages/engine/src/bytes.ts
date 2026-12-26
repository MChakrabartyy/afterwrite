const decoder = new TextDecoder()

export function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((size, p) => size + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

export const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

export function startsWith(bytes: Uint8Array, prefix: string): boolean {
  if (bytes.length < prefix.length) return false
  for (let i = 0; i < prefix.length; i++) if (bytes[i] !== prefix.charCodeAt(i)) return false
  return true
}

export function allZero(bytes: Uint8Array, start = 0, end = bytes.length): boolean {
  for (let i = start; i < end; i++) if (bytes[i]) return false
  return true
}

/** Up to `limit` bytes as text, with line breaks and control characters shown as spaces. */
export function preview(bytes: Uint8Array, start: number, end: number, limit = 120): string {
  const cut = decoder.decode(bytes.subarray(start, Math.min(end, start + limit)))
  return cut.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
}

export const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ')

export const plural = (count: number, word: string) => `${count.toLocaleString('en')} ${word}${count === 1 ? '' : 's'}`

/**
 * Limits how much a reader spends on places that only look like the start of a record.
 * Without it, a file built for the purpose takes time that grows with the square of its size.
 */
export class Budget {
  #left: number
  constructor(bytes: Uint8Array) { this.#left = 16 * bytes.length + 1024 * 1024 }
  spend(amount: number): boolean {
    this.#left -= amount
    return this.#left > 0
  }
  get spent(): boolean { return this.#left <= 0 }
  get note(): string {
    return this.spent ? ' Afterwrite stopped looking for readable data after this, because too much of it only looks like a record.' : ''
  }
}
