# Counting exactly

**Context.** The first version used Cloudflare's rate limit binding. All local tests passed. On the live site, 100 calls at once with one key all went through a limit of 30 a minute.

**Choice.** One Durable Object for each caller counts every request, as described in [limits](../limits.md). Its counts are stored, because Cloudflare clears the memory of an object that is quiet for ten seconds.

**Rejected.** The rate limit binding, which counts in each running copy of the Worker. Counting in the database, which would add a write to every request for all callers in one place.

**Cost.** Each request that is let through also uses a Durable Object request. A caller who is already over the limit is mostly refused from memory, so a flood does not reach the counter each time.
