import { Link } from 'wouter'

export const Privacy = () => (
  <div className="narrow">
    <h1>Privacy</h1>
    <h2>Files you open here</h2>
    <p>They are read by your own browser and never sent to us. Close the tab and nothing remains.</p>
    <h2>Files you send to the API or the hosted MCP server</h2>
    <p>They are read in memory to answer your request, and not stored.</p>
    <h2>If you create an account</h2>
    <p>We store a one-way hash of your account key, never the key. We don’t ask for a name, an email or a phone number. For each report you save we keep:</p>
    <ul>
      <li>the file’s name, size and SHA-256 fingerprint</li>
      <li>which parts were kept, damaged or readable, and why it stopped</li>
      <li>your note</li>
    </ul>
    <p>Saved reports hold no content from the file. The name and the note are whatever you make them. A shared link shows all of this to anyone who has it, until you stop sharing.</p>
    <p>You can download or delete everything in <Link href="/settings">Settings</Link>. Deleting works at once.</p>
    <h2>Cookies and tracking</h2>
    <p>One cookie keeps you signed in, for 30 days, and your browser remembers that you have signed in here. Without an account, neither is there. There is no analytics, no advertising and nothing loaded from other companies.</p>
    <p>The site runs on Cloudflare, which sees your IP address, as any host does. We use it to limit how often one visitor can call the API, and don’t save it with your account.</p>
  </div>
)

export const NotFound = () => (
  <div className="narrow">
    <h1>There is no page here</h1>
    <p>The address may be mistyped, or the page has moved. <Link href="/">Go to the start</Link> or <Link href="/open">open a file</Link>.</p>
  </div>
)
