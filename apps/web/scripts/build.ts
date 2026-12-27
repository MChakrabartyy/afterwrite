// Builds everything the site serves into dist: the pages as plain HTML, the browser code,
// the examples and the command line package.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build as bundle } from 'esbuild'
import { build } from 'vite'
import { inspect } from '@afterwrite/engine'

const web = join(import.meta.dirname, '..')
const dist = join(web, 'dist')
const server = join(web, '.server')
const tool = join(web, '../../packages/afterwrite')

// The map on the first page is there before any script runs, so its data is part of the page.
const example = inspect(new Uint8Array(readFileSync(join(web, 'public/samples/orders.db-wal'))), { format: 'sqlite-wal' })
writeFileSync(join(web, 'src/home.json'), `${JSON.stringify({
  format: example.format, size: example.size, headerEnd: example.headerEnd,
  units: example.units.map(({ start, end, complete, status }) => ({ start, end, complete, status })),
})}\n`)

const configFile = join(web, 'vite.config.ts')
await build({ configFile, logLevel: 'warn', build: { outDir: dist, emptyOutDir: true } })
await build({ configFile, logLevel: 'warn', build: { outDir: server, emptyOutDir: true, ssr: join(web, 'src/server.tsx'), copyPublicDir: false } })

const { fullTitle, PAGES, render } = await import(pathToFileURL(join(server, 'server.js')).href) as typeof import('../src/server.tsx')
const template = readFileSync(join(dist, 'index.html'), 'utf8')
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
const write = (file: string, title: string, head: string, page: string) => {
  mkdirSync(dirname(join(dist, file)), { recursive: true })
  writeFileSync(join(dist, file), template.replace('<title>Afterwrite</title>', () => `<title>${escape(title)}</title>`)
    .replace('<!--head-->', () => head).replace('<!--page-->', () => page))
}
for (const page of PAGES) {
  const title = fullTitle(page)
  const head = page.hidden ? '<meta name="robots" content="noindex" />'
    : `<meta name="description" content="${escape(page.description!)}" />\n    <meta property="og:title" content="${escape(title)}" />\n    <meta property="og:description" content="${escape(page.description!)}" />`
  write(page.path === '/' ? 'index.html' : `${page.path.slice(1)}.html`, title, head, render(page.path))
}
write('404.html', fullTitle(), '<meta name="robots" content="noindex" />', render('/no-such-page'))
rmSync(server, { recursive: true })

// One package without dependencies, so that it installs straight from this site.
const work = mkdtempSync(join(tmpdir(), 'afterwrite-package-'))
const { version, description, engines } = JSON.parse(readFileSync(join(tool, 'package.json'), 'utf8'))
await bundle({
  entryPoints: { cli: join(tool, 'src/cli.ts'), log: join(tool, 'src/log.ts') },
  bundle: true, splitting: true, format: 'esm', platform: 'node', target: 'node22', outdir: work, legalComments: 'eof',
  // Some bundled code still calls require for Node's own modules.
  banner: { js: "import { createRequire as __require } from 'node:module'; const require = __require(import.meta.url);" },
})
cpSync(join(tool, 'types.d.ts'), join(work, 'log.d.ts'))
writeFileSync(join(work, 'package.json'), JSON.stringify({
  name: 'afterwrite', version, description, type: 'module', engines,
  bin: { afterwrite: './cli.js' }, exports: { types: './log.d.ts', default: './log.js' },
}, null, 2))
const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--json'], { cwd: work, encoding: 'utf8' }))
cpSync(join(work, filename), join(dist, 'afterwrite.tgz'))
rmSync(work, { recursive: true })
console.log(`Built ${PAGES.length + 1} pages and the command line package in dist.`)
