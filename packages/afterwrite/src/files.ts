import fs from 'node:fs'
import { basename, resolve } from 'node:path'

/** A mistake by the person at the keyboard. The message is all they need, without a stack trace. */
export class Mistake extends Error {}

const LARGEST = 2 ** 31 - 1

export function readFile(path: string): Uint8Array {
  let info: fs.Stats
  try {
    info = fs.statSync(path)
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException
    throw new Mistake(code === 'ENOENT' ? `${path} does not exist.` : `${path} cannot be read: ${message}`)
  }
  if (!info.isFile()) throw new Mistake(`${path} is not a file.`)
  if (info.size > LARGEST) throw new Mistake(`${path} is larger than 2 GB, the most Afterwrite can read.`)
  try {
    return new Uint8Array(fs.readFileSync(path))
  } catch (error) {
    throw new Mistake(`${path} cannot be read: ${(error as Error).message}`)
  }
}

/** Write a new file. An existing one is never touched. */
export function writeNew(path: string, bytes: Uint8Array): void {
  let file: number
  try {
    file = fs.openSync(path, 'wx')
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException
    throw new Mistake(code === 'EEXIST' ? `${path} already exists, and Afterwrite never replaces a file. Choose another name.`
      : `${path} cannot be written: ${message}`)
  }
  try {
    for (let at = 0; at < bytes.length;) at += fs.writeSync(file, bytes, at)
    fs.fsyncSync(file)
  } finally {
    fs.closeSync(file)
  }
}

export const nameOf = (path: string) => basename(resolve(path))
