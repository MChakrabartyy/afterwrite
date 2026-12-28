# Keys instead of passwords

**Context.** Accounts exist only to save cases and to make API keys. Email and passwords bring reset mails, leaks and a mail provider that could cost money.

**Choice.** An [account](../accounts.md) is one random key of 160 bits. A plain SHA-256 is enough to store it, because there is nothing to guess.

**Rejected.** Email with a password, and signing in with another company.

**Cost.** A lost key cannot be replaced, so the page that shows it offers to copy it or save it as a file.
