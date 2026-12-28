# One engine everywhere

**Context.** The first plan was a Python service. Then every file would have to be uploaded, and the browser, command line and API could drift apart.

**Choice.** One [engine](../engine.md) in TypeScript with no dependencies. The [website](../website.md), the [command line](../command-line.md) and the [reader](../reader.md) all call it.

**Rejected.** Python on a server, and a second reader in JavaScript for the browser.

**Cost.** The whole file must fit in memory, and it is slower than a program written in C or Rust. It reads 50 MB in under half a second, which is enough here.
