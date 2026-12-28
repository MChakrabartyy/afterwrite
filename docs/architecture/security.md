# Security

What could go wrong for a visitor, or for the person who runs Afterwrite, and what stops it.

## Nobody can spend the owner's money

- There is no paid service behind Afterwrite, and no secret in it. No request leads to a provider that charges.
- It runs on Cloudflare's free plan without a payment card. Reaching a cap pauses the service. It cannot cost anything.
- The [limits](limits.md) keep one caller from causing that pause alone.
- Afterwrite calls no AI model. The [MCP tools](mcp-tools.md) are used by the visitor's own assistant, on the visitor's own plan.

## Where trust ends

| Border | What crosses it | What guards it |
| --- | --- | --- |
| A file to the [engine](engine.md) | Bytes that anyone may have built | Bounds checks, a work budget, and no code that runs from a file |
| Browser to [API](api.md) | Requests from anyone | Limits first, then the key, then a fixed shape for the input |
| API to [reader](reader.md) | Requests already checked | Only the Worker can reach it, and it sets the account itself |
| API to [storage](storage.md) | Values from callers | Bound parameters, and an account check in each query for a private case or key |

## What a leak would show

- [Accounts](accounts.md) have no name or email. The database holds hashes of keys, which open nothing.
- Saved cases hold file names, notes, sizes and positions, and never content from a file.
- The [website](website.md) reads files in the browser and loads nothing from other companies. A content security policy enforces the second part.

## What is left

- Anyone with a share link can see that report, until sharing is turned off.
- Many computers together can use up the day's free requests. The API then pauses until midnight UTC.
