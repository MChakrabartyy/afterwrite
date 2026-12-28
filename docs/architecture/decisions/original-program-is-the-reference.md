# The original program is the reference

**Context.** A recovery tool that disagrees with SQLite about what is saved is worse than none. The documentation leaves room for mistakes at the edges.

**Choice.** SQLite and Redis decide what is right. The [tests](../tests.md) damage logs at every byte and compare each answer of the [formats](../formats.md) with theirs.

**Rejected.** Tests with answers written by hand. They would repeat the same misunderstanding as the code.

**Cost.** The tests need Redis installed, and there is no such judge for JSON Lines or for Afterwrite's own format.
