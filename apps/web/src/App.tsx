import { useEffect, useRef, type ComponentType } from 'react'
import { Link, Route, Router, Switch, useLocation } from 'wouter'
import { useSignedIn } from './api.ts'
import { CasePage, Cases, Settings, SharedPage, Start, StatusPage } from './pages/account.tsx'
import { DocsApi, DocsCommandLine, DocsFiles, DocsLibrary, DocsMcp, DocsTesting } from './pages/docs.tsx'
import { CrashPage, RecoverPage, ReportPage } from './pages/file.tsx'
import { Home } from './pages/home.tsx'
import { Limits, NotFound, Privacy } from './pages/plain.tsx'

export interface Page { path: string; title: string; description?: string; page: ComponentType; hidden?: boolean }
const about = 'Open the log a crash left behind, see where the last good write ends and why, and save a clean copy.'
export const PAGES: Page[] = [
  { path: '/', title: 'Afterwrite: recover logs after a crash', description: about, page: Home },
  { path: '/open', title: 'Open a log', description: 'Read a SQLite, Redis or JSON Lines log in your browser. Nothing is uploaded.', page: ReportPage },
  { path: '/open/recover', title: 'Recover a clean copy', page: RecoverPage, hidden: true },
  { path: '/open/crash-test', title: 'Crash test', page: CrashPage, hidden: true },
  { path: '/cases', title: 'Saved cases', page: Cases, hidden: true },
  { path: '/case', title: 'Saved case', page: CasePage, hidden: true },
  { path: '/shared', title: 'Shared report', page: SharedPage, hidden: true },
  { path: '/start', title: 'Sign in', page: Start, hidden: true },
  { path: '/settings', title: 'Settings', page: Settings, hidden: true },
  { path: '/docs', title: 'How it works', description: 'The rules Afterwrite follows for each kind of log.', page: DocsFiles },
  { path: '/docs/command-line', title: 'Command line', description: 'Inspect, recover and crash-test logs from a terminal.', page: DocsCommandLine },
  { path: '/docs/library', title: 'Log library', description: 'An append-only log for Node that confirms a record only once it is on the disk.', page: DocsLibrary },
  { path: '/docs/api', title: 'Web API', description: 'Inspect and recover logs over HTTP.', page: DocsApi },
  { path: '/docs/mcp', title: 'MCP server', description: 'Let an AI assistant inspect and recover logs.', page: DocsMcp },
  { path: '/docs/testing', title: 'How it is tested', description: 'Compared with SQLite and Redis at every byte.', page: DocsTesting },
  { path: '/limits', title: 'What it can and can’t do', description: 'What Afterwrite finds in a damaged log, and what no tool can bring back.', page: Limits },
  { path: '/privacy', title: 'Privacy', description: 'What Afterwrite stores, and what it does not.', page: Privacy },
  { path: '/status', title: 'Status', page: StatusPage, hidden: true },
]
export const fullTitle = (page?: Page) => !page ? 'Page not found | Afterwrite' : page.path === '/' ? page.title : `${page.title} | Afterwrite`

const Logo = () => (
  <Link href="/" className="logo" aria-label="Afterwrite, home">Afterwrite<svg width="5" height="22" aria-hidden="true"><rect width="5" height="22" /></svg></Link>
)

function Header() {
  const [path] = useLocation()
  const signedIn = useSignedIn()
  const link = (to: string, name: string) => <Link href={to} aria-current={path === to || path.startsWith(`${to}/`) ? 'page' : undefined}>{name}</Link>
  return (
    <header>
      <div className="wide">
        <Logo />
        <nav aria-label="Main">{link('/open', 'Open a file')}{link('/docs', 'How it works')}{signedIn ? <>{link('/cases', 'Cases')}{link('/settings', 'Settings')}</> : link('/start', 'Sign in')}</nav>
      </div>
    </header>
  )
}

function Body() {
  const [path] = useLocation()
  const main = useRef<HTMLElement>(null)
  const last = useRef(path)
  useEffect(() => {
    document.title = fullTitle(PAGES.find((p) => p.path === path))
    if (last.current === path) return
    // A new page, reached without a reload: start at its top, and tell screen readers.
    const sameFile = last.current.startsWith('/open') && path.startsWith('/open')
    last.current = path
    if (!sameFile) scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [path])
  return (
    <div className={path === '/' ? 'front' : undefined}>
      <a href="#main" className="skip">Skip to the content</a>
      <Header />
      <main id="main" ref={main} tabIndex={-1}>
        <Switch>
          {PAGES.map((p) => <Route key={p.path} path={p.path} component={p.page} />)}
          <Route component={NotFound} />
        </Switch>
      </main>
      <footer>
        <div className="wide">
          <p>Afterwrite is free, and its source is <a href="https://github.com/MChakrabartyy/afterwrite">on GitHub</a>. Found a file it gets wrong? <a href="https://github.com/MChakrabartyy/afterwrite/issues">Report it</a>.</p>
          <nav aria-label="More"><Link href="/docs/testing">How it is tested</Link><Link href="/limits">Limits</Link><Link href="/privacy">Privacy</Link><Link href="/status">Status</Link></nav>
        </div>
      </footer>
    </div>
  )
}

/** The first render in the browser must match the prerendered page, which knows no search text. */
export const App = ({ path }: { path?: string }) => <Router ssrPath={path} ssrSearch=""><Body /></Router>
