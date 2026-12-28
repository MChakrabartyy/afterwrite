// Draws the architecture map from the links between the notes in docs/architecture, so the
// picture cannot say something that the notes do not. Run: npm run map
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'

export const NOTES = join(import.meta.dirname, '../docs/architecture')

const LAYERS = {
  engine: { title: 'Engine', light: '#c2410c', dark: '#fb8a4c', notes: ['engine', 'formats', 'mcp-tools'] },
  yours: { title: 'On your computer', light: '#2456c7', dark: '#7ea6ff', notes: ['website', 'command-line', 'log-library'] },
  hosted: { title: 'Hosted', light: '#0f766e', dark: '#4fd1bd', notes: ['api', 'reader', 'limits', 'accounts', 'storage'] },
  whole: { title: 'Across all of it', light: '#7c3aad', dark: '#c99af0', notes: ['flows', 'security', 'tests', 'release'] },
  decisions: { title: 'Decisions', light: '#6b7f80', dark: '#93a7a8', notes: [] as string[] },
}
type Layer = keyof typeof LAYERS

export interface Note { id: string; title: string; text: string; layer: Layer; links: string[] }

export function readNotes(): Note[] {
  // The index links to everything, so on the map it would only hide the shape.
  const files = (readdirSync(NOTES, { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.md') && f !== 'README.md').sort()
  return files.map((file) => {
    const text = readFileSync(join(NOTES, file), 'utf8')
    const id = file.slice(0, -3)
    const layer = id.startsWith('decisions/') ? 'decisions' : (Object.keys(LAYERS) as Layer[]).find((l) => LAYERS[l].notes.includes(id))
    if (!layer) throw new Error(`${file} has no layer. Add it to LAYERS in scripts/map.ts.`)
    const links = [...text.matchAll(/\]\(([^)#:]+\.md)\)/g)].map(([, to]) => posix.join(posix.dirname(file), to).slice(0, -3))
    return { id, layer, text, title: /^# (.+)$/m.exec(text)![1], links: [...new Set(links)] }
  })
}

const [WIDTH, HEIGHT] = [1200, 760]
type Dot = Note & { x: number; y: number; r: number }

/** Dots push each other away, and links pull them together. It uses no chance, so the same notes give the same map. */
function arrange(notes: Note[]): { dots: Dot[]; lines: [Dot, Dot][] } {
  const pairs = new Set(notes.flatMap((n) => n.links.map((to) => [n.id, to].sort().join(' '))))
  const degree = (id: string) => [...pairs].filter((p) => p.split(' ').includes(id)).length
  const dots: Dot[] = notes.map((n, i) => {
    const turn = i * 2.399963 // The golden angle spreads the starting points evenly.
    return { ...n, x: Math.cos(turn) * 40 * Math.sqrt(i + 1), y: Math.sin(turn) * 40 * Math.sqrt(i + 1), r: 6 + 2 * degree(n.id) }
  })
  const at = new Map(dots.map((d) => [d.id, d]))
  const lines = [...pairs].map((p) => p.split(' ').map((id) => at.get(id)!) as [Dot, Dot])
  for (let step = 0; step < 1500; step++) {
    const heat = 1 - step / 1500
    const move = new Map(dots.map((d) => [d, { x: -d.x * 0.012, y: -d.y * 0.03 }]))
    for (const a of dots) {
      for (const b of dots) {
        if (a === b) continue
        const [dx, dy] = [a.x - b.x, (a.y - b.y) * 1.5] // Labels are wide, so dots need more room above and below.
        const far = Math.max(dx * dx + dy * dy, 100)
        move.get(a)!.x += (dx / far) * 420
        move.get(a)!.y += (dy / far) * 420
      }
    }
    for (const [a, b] of lines) {
      const [dx, dy] = [b.x - a.x, b.y - a.y]
      const pull = 0.03 * (1 - 95 / Math.max(Math.sqrt(dx * dx + dy * dy), 1))
      move.get(a)!.x += dx * pull; move.get(a)!.y += dy * pull
      move.get(b)!.x -= dx * pull; move.get(b)!.y -= dy * pull
    }
    for (const d of dots) {
      const { x, y } = move.get(d)!
      const size = Math.max(Math.sqrt(x * x + y * y), 1)
      const most = 1 + 14 * heat
      d.x += (x / size) * Math.min(size, most)
      d.y += (y / size) * Math.min(size, most)
    }
  }
  const fit = (axis: 'x' | 'y', from: number, to: number) => {
    const [low, high] = [Math.min(...dots.map((d) => d[axis])), Math.max(...dots.map((d) => d[axis]))]
    for (const d of dots) d[axis] = Math.round(from + ((d[axis] - low) / (high - low)) * (to - from))
  }
  fit('x', 130, WIDTH - 130)
  fit('y', 50, HEIGHT - 110)
  return { dots, lines }
}

export function draw(notes: Note[], theme: 'light' | 'dark'): string {
  const { dots, lines } = arrange(notes)
  const look = theme === 'light' ? { back: '#fbfcfb', line: '#b4c4c2', text: '#0f2a2e' } : { back: '#161b1c', line: '#3d4a4b', text: '#dbe5e4' }
  const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const layers = Object.values(LAYERS)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="t" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" fill="${look.text}">
<title id="t">Map of Afterwrite: ${dots.length} notes and the ${lines.length} links between them</title>
<rect width="${WIDTH}" height="${HEIGHT}" rx="14" fill="${look.back}"/>
<g stroke="${look.line}" stroke-width="1.25">
${lines.map(([a, b]) => `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`).join('\n')}
</g>
<g>
${dots.map((d) => `<circle cx="${d.x}" cy="${d.y}" r="${d.r}" fill="${LAYERS[d.layer][theme]}"/>`).join('\n')}
</g>
<g text-anchor="middle" stroke="${look.back}" stroke-width="4" stroke-linejoin="round" paint-order="stroke">
${dots.map((d) => `<text x="${d.x}" y="${d.y + d.r + (d.layer === 'decisions' ? 15 : 18)}" font-size="${d.layer === 'decisions' ? 13 : 16}"${d.layer === 'decisions' ? '' : ' font-weight="600"'}>${escape(d.title)}</text>`).join('\n')}
</g>
<g font-size="14">
${layers.map((l, i) => `<circle cx="${190 + i * 190}" cy="${HEIGHT - 30}" r="6" fill="${l[theme]}"/><text x="${204 + i * 190}" y="${HEIGHT - 25}">${l.title}</text>`).join('\n')}
</g>
</svg>
`
}

export const mapFile = (theme: string) => join(NOTES, `map-${theme}.svg`)

if (import.meta.main) {
  const notes = readNotes()
  for (const theme of ['light', 'dark'] as const) writeFileSync(mapFile(theme), draw(notes, theme))
  console.log(`Drew ${notes.length} notes in ${dirname(mapFile('light'))}.`)
}
