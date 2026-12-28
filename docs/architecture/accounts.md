# Accounts

An account is one random key. There is no name, email or password. See [keys instead of passwords](decisions/keys-instead-of-passwords.md).

**Files:** `apps/web/worker/keys.ts`

| Secret | What it opens | Where it lives |
| --- | --- | --- |
| Account key | Signs in on the website | With the person |
| Session | The website, for 30 days | A cookie that scripts cannot read |
| API key | The [API](api.md) and the hosted MCP server | With the person's program |

All three are random and 160 bits long. [Storage](storage.md) holds only their SHA-256 hashes.

An API key can read files and manage saved cases. It cannot make more keys, export or delete the account.

## How it fails

- A lost account key cannot be replaced. The page that shows it offers to copy it or save it as a file.
- A request that changes something with a cookie must come from the website itself. Another site gets status 403.
- An API key that does not have the right shape is refused without asking the database.
