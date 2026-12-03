---
status: accepted
date: 2026-12-03
tags: [deck, hooks, auto-mode]
supersedes: []
superseded_by: []
paths: [docs/design/author-passthrough/architecture.md, hooks/deck-author.js, deck/client.mjs, deck/tools.mjs]
---
# The author hook passes a truthful author through untouched

Amends ADR 0027, whose hook rewrote every deck call's input to stamp `author`. Claude Code voids the auto-mode review of every classified call issued after a call a `PreToolUse` hook rewrote in the same response; overnight 117 of 906 such calls were voided (analysis itm_d14e9f571444, confirmed by experiment on Claude Code 2.1.334). We decided that `hooks/deck-author.js` prints nothing when `tool_input.author` is a string equal to the payload's `agent_type` (`""` when there is none; an absent author read as `""`), and stamps every other author as before; that each agent granted a deck tool passes its literal `pilot:<frontmatter name>` (`pilot:pilot` for the pilot, which `pilot start` runs with `--agent pilot:pilot`); and that the MCP entry (`deckToolHandler` in `deck/client.mjs`) fills an absent author with `""`, so a passed-through call reads in the daemon as a stamped `""` did. The stored author is still the harness's `agent_type` on every call: passthrough needs exact equality, so no agent can claim another's. Rejected: deck calls placed last by prose (only obedience holds it); allow-listing the voided shapes (loosens review); a `PermissionDenied` retry (ignored for a no-verdict); identifying the caller in the MCP server (the stdio client is shared; no channel).

**Consequences**: a definition renamed without its literal falls back to the stamp, and to the voids; a test lists every deck-granted definition and its literal. A plain `/pilot:pilot` session (no `agent_type`) passing `pilot:pilot` is stamped as before. A Claude Code release that also voids on a hook that runs and prints nothing would undo this: rerun the two scratch arms of the run's spec 3 at each version bump.
