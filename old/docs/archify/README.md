# QA Control Room · Archify Gallery

Open [index.html](index.html) in a browser. Starting Next.js is not required. Each diagram HTML file is self-contained; keep this folder and its thumbnails together when sharing the complete gallery.

The filenames preserve the original links to each diagram.

## Examples

- [Technical architecture](technical-architecture.html) — Follow a signed event through the per-issue queue, OpenCode, the agents, and Playwright. The return path shows how the bot writes to Jira. [JSON source](technical-architecture.json), [screenshots](technical-architecture.visual-check.html).

- [01 · QA Control Room Architecture](01-arquitectura.html) — `architecture`. [JSON source](01-arquitectura.json), [screenshots](01-arquitectura.visual-check.html).
- [02 · Story Lifecycle](02-estados.html) — `lifecycle`. [JSON source](02-estados.json), [screenshots](02-estados.visual-check.html).
- [03 · From Webhook to Execution](03-secuencia.html) — `sequence`. [JSON source](03-secuencia.json), [screenshots](03-secuencia.visual-check.html).
- [04 · Three Agent Contracts](04-responsabilidades.html) — `workflow`. [JSON source](04-responsabilidades.json), [screenshots](04-responsabilidades.visual-check.html).
- [05 · Evidence Traceability](05-evidencia.html) — `dataflow`. [JSON source](05-evidencia.json), [screenshots](05-evidencia.visual-check.html).
- [06 · Context and Write Identities](06-identidades.html) — `architecture`. [JSON source](06-identidades.json), [screenshots](06-identidades.visual-check.html).

## Source Evidence

- `app/api/jira/webhook/route.ts`: HMAC, event identifier, and HTTP response.
- `lib/jira-orchestrator.ts`: in-memory deduplication, per-issue queue, OpenCode execution, and transitions.
- `lib/jira.ts` and `scripts/jira-bot.mjs`: REST and bot identities.
- `AGENTS.md`, `README.md`, `opencode.json`, and `e2e/`: agent contracts, MCP connection, and test evidence.

The lifecycle diagram shows Jira states in its first lane and consequences of a Test Author process failure in the lower lanes. Those consequences are not additional board states. The failure path illustrates that stage; the orchestrator also logs other errors. Automatic advancement requires OpenCode to finish with exit code 0; there is no direct check of the Playwright report.

The sequence illustrates an accepted execution waiting for the previous task for the same issue. A duplicate returns `accepted: false` without starting another execution. Out-of-scope events do not execute either. The 202 response and process startup are asynchronous, with no guaranteed observable network ordering.

The dashboard contains demo data. These diagrams describe the code; they do not certify a Jira execution or test outcomes.

## Verification

Each of the six numbered diagrams has a deterministic delivery receipt containing specification and artifact SHA-256 hashes. Browser evidence and visual review status are recorded separately in [verification.json](verification.json).

The automatic receipts retain `visualReview: pending` because automated checks cannot certify visual review. Screenshot inspection is recorded separately. Not every viewer interaction or export format was manually exercised.

## Regenerating an Example

```sh
nvm use
node ~/.agents/skills/archify/bin/archify.mjs validate architecture docs/archify/01-arquitectura.json --quality showcase --json
node ~/.agents/skills/archify/bin/archify.mjs deliver architecture docs/archify/01-arquitectura.json docs/archify/01-arquitectura.html --quality showcase --json
node ~/.agents/skills/archify/bin/archify.mjs visual-check docs/archify/01-arquitectura.html --json
```

Any modification requires fresh receipts and screenshot review.
