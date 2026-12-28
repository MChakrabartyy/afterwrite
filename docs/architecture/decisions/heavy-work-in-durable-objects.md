# Heavy work in Durable Objects

**Context.** Cloudflare's free plan gives an ordinary Worker 10 ms of computing for each request. Reading a damaged file can take longer.

**Choice.** The Worker checks the caller and forwards the file to a Durable Object, the [reader](../reader.md). In a test on the same plan, each of 275 Durable Object runs finished about 20 seconds of work, while most ordinary Workers were stopped after about 0.2 seconds.

**Rejected.** A server that runs all the time, which costs money or sleeps when it is quiet. Hoping that short overruns are allowed.

**Cost.** One more step for each file, and a second daily allowance to stay inside. The [limits](../limits.md) cover both.
