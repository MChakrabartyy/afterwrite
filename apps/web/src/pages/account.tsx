import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useSearch } from 'wouter'
import { api, setSignedIn, useApi, useSignedIn, type ApiKey, type Case, type Shared } from '../api.ts'
import { Copy, day, Form, Notice, number } from '../ui.tsx'
import { SavedReport } from './report.tsx'
import { SampleStrip } from './sample-files.tsx'

const text = (data: FormData, name: string) => String(data.get(name) ?? '').trim()

function Members({ children }: { children: ReactNode }) {
  const signedIn = useSignedIn()
  if (signedIn) return children
  if (signedIn === undefined) return <Notice>Loading…</Notice>
  return <p>You need to be signed in for this. <Link href="/start">Sign in or create an account</Link>.</p>
}

export function Start() {
  const [, go] = useLocation()
  const wanted = new URLSearchParams(useSearch()).get('next')
  // Only pages of this site, so that a link cannot send someone elsewhere after they sign in.
  const next = wanted && /^\/[a-z]/.test(wanted) ? wanted : '/cases'
  const [key, setKey] = useState<string>()
  if (key) {
    return (
      <div className="narrow">
        <h1>Keep this key</h1>
        <p>It is the only way back into your account. We store no name or email, so nobody can send it to you again.</p>
        <p className="secret"><code>{key}</code></p>
        <p className="actions"><Copy text={key} /><button type="button" className="quiet" onClick={() => {
          const link = document.createElement('a')
          link.href = URL.createObjectURL(new Blob([`Afterwrite account key\n${key}\n`]))
          link.download = 'afterwrite-key.txt'
          link.click()
        }}>Download as a text file</button></p>
        <button type="button" className="button" onClick={() => go(next)}>I have saved it</button>
      </div>
    )
  }
  return (
    <div className="narrow">
      <h1>Save your reports</h1>
      <p>Opening, recovering and testing files needs no account. One lets you keep reports, share them, and use the API and the hosted MCP server.</p>
      <h2>New here</h2>
      <p>An account is one long key. There is no email, name or password.</p>
      <Form action="Create an account" onSubmit={async () => {
        const { accountKey } = await api<{ accountKey: string }>('POST', '/accounts')
        setSignedIn(true)
        setKey(accountKey)
      }} />
      <h2>Have a key</h2>
      <Form action="Sign in" onSubmit={async (data) => {
        await api('POST', '/session', text(data, 'key'))
        setSignedIn(true)
        go(next)
      }}>
        <label>Account key<input name="key" required autoComplete="current-password" autoCapitalize="none" spellCheck={false} maxLength={120} placeholder="aw-" /></label>
      </Form>
    </div>
  )
}

function CaseList() {
  const { data, error } = useApi<{ cases: Case[] }>('/cases')
  if (error) return <Notice problem>{error.message}</Notice>
  if (!data) return <Notice>Loading…</Notice>
  if (!data.cases.length) return <p>Nothing saved yet. <Link href="/open">Open a file</Link> and choose “Save this report”.</p>
  return (
    <ul className="cases">
      {data.cases.map((c) => (
        <li key={c.id}>
          <Link href={`/case?id=${c.id}`}><b>{c.fileName}</b><span>{c.report.headline}</span></Link>
          <small>{day(c.savedAt)}{c.shareToken && ', shared by link'}</small>
        </li>
      ))}
    </ul>
  )
}
const ExampleCase = () => (
  <>
    <h1>Keep what you found, and show someone</h1>
    <p>A case keeps the report, never the file. Add a note, share it by link or print it. You need an account to save one: a single key, with no email.</p>
    <p className="actions"><Link href="/start" className="button">Sign in or create an account</Link></p>
    <figure className="example-case">
      <figcaption>An example</figcaption>
      <h2>Transaction 53 is damaged. The 52 transactions before it are intact, and 11 transactions after it can still be read.</h2>
      <SampleStrip file="orders.db-wal" />
      <p><b>orders.db-wal</b> Last good write ends at byte 275,656. Page 265 does not match its checksum.</p>
      <p className="example-note">Copied both files before restarting the shop. Went back over orders 331 to 365 by hand, then replaced the disk.</p>
    </figure>
  </>
)
export function Cases() {
  const signedIn = useSignedIn()
  return <div className="wide">{signedIn === false ? <ExampleCase /> : <><h1>Saved cases</h1><Members><CaseList /></Members></>}</div>
}

function OneCase({ id }: { id: string }) {
  const [, go] = useLocation()
  const path = `/cases/${encodeURIComponent(id)}`
  const { data, error, set } = useApi<Case>(path)
  const [sure, setSure] = useState(false)
  if (error) return <Notice problem>{error.message}</Notice>
  if (!data) return <Notice>Loading…</Notice>
  const link = data.shareToken && `${location.origin}/shared#${data.shareToken}`
  return (
    <>
      <SavedReport saved={data} />
      <div className="split no-print">
        <Form action="Save note" done="Note saved." onSubmit={async (form) => set(await api<Case>('PATCH', path, { note: text(form, 'note') }))}>
          <label>Note<textarea name="note" rows={5} maxLength={2000} defaultValue={data.note} placeholder="What happened, and what you did about it" /></label>
        </Form>
        <div>
          <h2>Share</h2>
          {link
            ? <><p>Anyone with this link can read the report and the note:</p><p className="secret"><code>{link}</code></p><Copy text={link} /></>
            : <p>Only you can see this. A link lets others read the report and the note, without an account.</p>}
          <Form action={link ? 'Stop sharing' : 'Create a link'} onSubmit={async () => set(await api<Case>('PATCH', path, { shared: !link }))} />
        </div>
      </div>
      {data.note && <p className="only-print">{data.note}</p>}
      <p className="actions no-print">
        <button type="button" className="quiet" onClick={() => print()}>Print or save as PDF</button>
        {sure
          ? <Form className="inline" action="Yes, delete it" onSubmit={async () => { await api('DELETE', path); go('/cases') }} />
          : <button type="button" className="quiet danger" onClick={() => setSure(true)}>Delete this case</button>}
      </p>
    </>
  )
}
export function CasePage() {
  const id = new URLSearchParams(useSearch()).get('id')
  return <div className="wide"><p className="no-print"><Link href="/cases">All cases</Link></p><Members>{id ? <OneCase key={id} id={id} /> : <p>This address is missing the case. Choose one from the list.</p>}</Members></div>
}

/** The token is after the #, so browsers never send it with the request for the page. */
export function SharedPage() {
  const [token, setToken] = useState<string>()
  useEffect(() => {
    const read = () => setToken(location.hash.slice(1) || 'missing')
    read()
    addEventListener('hashchange', read)
    return () => removeEventListener('hashchange', read)
  }, [])
  const { data, error } = useApi<Shared>(token && `/shared/${encodeURIComponent(token)}`)
  return (
    <div className="wide">
      {error && <><h1>Shared report</h1><Notice problem>{error.message}</Notice></>}
      {!data && !error && <Notice>Loading…</Notice>}
      {data && <><SavedReport saved={data} />{data.note && <section><h2>Note</h2><p className="note">{data.note}</p></section>}</>}
    </div>
  )
}

function Keys() {
  const { data, error, reload } = useApi<{ keys: ApiKey[] }>('/keys')
  const [created, setCreated] = useState<string>()
  return (
    <section>
      <h2>API keys</h2>
      <p>For your own programs and for the hosted MCP server. A key can read files and cases, but cannot open these settings.</p>
      {error && <Notice problem>{error.message}</Notice>}
      {created && <Notice><p>Copy this key now. It is not shown again.</p><p className="secret"><code>{created}</code></p><Copy text={created} /></Notice>}
      <ul className="cases">
        {data?.keys.map((k) => (
          <li key={k.id}><p><b>{k.name}</b> ends in <code>{k.hint}</code>, created {day(k.createdAt)}</p>
            <Form className="inline" action="Remove" onSubmit={async () => { await api('DELETE', `/keys/${k.id}`); await reload() }} /></li>
        ))}
      </ul>
      <Form action="Create a key" onSubmit={async (form) => {
        setCreated((await api<{ key: string }>('POST', '/keys', text(form, 'name'))).key)
        await reload()
      }}>
        <label>What is it for?<input name="name" required maxLength={60} placeholder="Backup script" /></label>
      </Form>
    </section>
  )
}

function AllSettings() {
  const [, go] = useLocation()
  const [sure, setSure] = useState(false)
  const leave = () => { setSignedIn(false); go('/') }
  return (
    <>
      <Keys />
      <section>
        <h2>Your data</h2>
        <p>A JSON file with every saved case and the names of your API keys.</p>
        <a className="button second" href="/api/v1/account/export" download>Download everything</a>
      </section>
      <section>
        <h2>Leave</h2>
        <Form action="Sign out" className="inline" onSubmit={async () => { await api('DELETE', '/session'); leave() }} />
        {sure
          ? <><p>This deletes your cases, shared links and API keys at once. It cannot be undone.</p>
            <div className="actions"><Form action="Delete everything" className="inline danger" onSubmit={async () => { await api('DELETE', '/account'); leave() }} /><button type="button" className="quiet" onClick={() => setSure(false)}>Keep my account</button></div></>
          : <button type="button" className="quiet danger" onClick={() => setSure(true)}>Delete my account</button>}
      </section>
    </>
  )
}
export const Settings = () => <div className="narrow"><h1>Settings</h1><Members><AllSettings /></Members></div>

type Usage = { api: string; database: string; readsLeft: number; readsPerDay: number }
export function StatusPage() {
  const { data, error } = useApi<Usage>('/status')
  return (
    <div className="narrow">
      <h1>Status</h1>
      <p>Checked when you opened this page.</p>
      {!data && !error && <Notice>Checking…</Notice>}
      {error && <Notice problem>The API did not answer: {error.message} Opening files in the browser still works, because it doesn’t use the server.</Notice>}
      {data && (
        <dl className="facts">
          <div><dt>Files in your browser</dt><dd>Working</dd></div>
          <div><dt>API, accounts and saved cases</dt><dd>Working</dd></div>
          <div><dt>API reads left today, shared by everyone</dt><dd>{number(data.readsLeft)} of {number(data.readsPerDay)}</dd></div>
        </dl>
      )}
      <p>The API runs on a fixed daily allowance. When it is used up it stops until midnight UTC. The website and the command line version keep working.</p>
    </div>
  )
}
