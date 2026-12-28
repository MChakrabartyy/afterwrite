# Flows

The three journeys that matter most, step by step.

## Open and recover a file on the website

No step leaves the browser. Parts: [website](website.md), [engine](engine.md).

```mermaid
sequenceDiagram
    actor Person
    participant Page
    participant Worker as Web Worker
    participant Engine
    Person->>Page: Drop orders.db-wal
    Page->>Worker: Bytes of the file
    Worker->>Engine: inspect
    Engine-->>Worker: Units, stop and reason
    Worker-->>Page: Report
    Page-->>Person: Map of the file, and why it stops
    Person->>Page: Add orders.db and recover
    Page->>Worker: recover with the database
    Worker->>Engine: Keep the safe transactions
    Engine-->>Worker: A new database
    Worker->>Worker: SQLite checks it
    Worker-->>Page: Clean copy, and what SQLite said
    Page-->>Person: Save the copy
```

## Read a file through the API

Everything cheap happens before anything expensive. Parts: [API](api.md), [limits](limits.md), [accounts](accounts.md), [reader](reader.md).

```mermaid
sequenceDiagram
    actor Program
    participant API as API (Worker)
    participant Gate
    participant D1 as Storage (D1)
    participant Reader
    Program->>API: POST /api/v1/inspect with an API key
    API->>Gate: Count this address
    Gate-->>API: May pass
    API->>D1: Whose key is this?
    D1-->>API: Account
    API->>Gate: Count this account
    Gate-->>API: May pass
    API->>D1: Take one read from today's totals
    D1-->>API: Taken
    API->>Reader: File and account
    Reader-->>API: Report
    API-->>Program: JSON
    Note over Program,Gate: Over a limit, the answer is 429 and the file is never read.
```

## Open a log after a crash

Parts: [log library](log-library.md), [formats](formats.md).

```mermaid
sequenceDiagram
    participant App as Your program
    participant Log as Log library
    participant Disk
    App->>Log: openLog("payments.awlog")
    Log->>Disk: Take the lock, read the log
    Log->>Log: Scan every record
    alt The last record is unfinished
        Log->>Disk: Save its bytes beside the log, then remove them
        Log-->>App: Open, with what was removed
    else Intact records after a bad one
        Log-->>App: Refuse, and change nothing
    end
    App->>Log: append(record)
    Log->>Disk: Write, then wait for the disk
    Log-->>App: Record number
```
