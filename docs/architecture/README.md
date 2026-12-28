# Architecture

Afterwrite is one recovery engine with several ways to reach it: a website that reads files in the browser, a command line, a log library, a web API and an MCP server.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="map-dark.svg">
  <img src="map-light.svg" alt="Graph of the notes in this folder and the links between them">
</picture>

Each dot is a note in this folder and each line is a link between two notes. A bigger dot has more links. The map is drawn from the notes by `scripts/map.ts`, and a test fails if the two stop matching.

This folder also opens as a vault in [Obsidian](https://obsidian.md): choose "Open folder as vault", then open the graph view.

## Engine

- [Engine](engine.md): finds the last good write, explains the first bad one, builds a clean copy
- [Formats](formats.md): the readers for SQLite, Redis, JSON Lines and Afterwrite logs
- [MCP tools](mcp-tools.md): what an AI assistant can ask for

## On your computer

- [Website](website.md): opens files in the browser and never uploads them
- [Command line](command-line.md): the same answers in a terminal, and crash tests for your own program
- [Log library](log-library.md): a log for Node.js that a crash cannot corrupt silently

## Hosted

- [API](api.md): the Cloudflare Worker that checks every request
- [Reader](reader.md): the Durable Object that does the heavy reading
- [Limits](limits.md): per minute, per day, and how they are counted
- [Accounts](accounts.md): one random key, no email
- [Storage](storage.md): five tables, and what is never in them

## Across all of it

- [Flows](flows.md): the three journeys that matter most, step by step
- [Security](security.md): where trust ends, and why nobody can spend the owner's money
- [Tests](tests.md): what is compared with SQLite and Redis, and what is not tested
- [Release](release.md): from a pull request to the live site

## Decisions

- [The original program is the reference](decisions/original-program-is-the-reference.md)
- [One engine everywhere](decisions/one-engine.md)
- [Files stay in the browser](decisions/files-stay-in-the-browser.md)
- [Keys instead of passwords](decisions/keys-instead-of-passwords.md)
- [Heavy work in Durable Objects](decisions/heavy-work-in-durable-objects.md)
- [Counting exactly](decisions/exact-counting.md)
