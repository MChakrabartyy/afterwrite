import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { draw, mapFile, NOTES, readNotes } from './map.ts'

const root = join(import.meta.dirname, '..')
const notes = readNotes()
const index = readFileSync(join(NOTES, 'README.md'), 'utf8')

test('the map matches the notes. If not, run: npm run map', () => {
  for (const theme of ['light', 'dark'] as const) expect(readFileSync(mapFile(theme), 'utf8') === draw(notes, theme), `map-${theme}.svg is up to date`).toBe(true)
})

test('every link leads to a note, and the index lists every note', () => {
  const known = new Set(notes.map((n) => n.id))
  for (const note of notes) {
    expect(note.links.filter((to) => !known.has(to)), `broken links in ${note.id}`).toEqual([])
    expect(index, 'the index').toContain(`](${note.id}.md)`)
  }
})

test('every file that a note names exists', () => {
  for (const { id, text } of [...notes, { id: 'README', text: index }]) {
    const named = [...text.matchAll(/`((?:apps|packages|scripts|\.github)\/[^`\s]+)`/g)].map(([, path]) => path)
    expect(named.filter((path) => !existsSync(join(root, path))), `missing files in ${id}`).toEqual([])
  }
})
