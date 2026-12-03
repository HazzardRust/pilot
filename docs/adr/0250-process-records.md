---
status: accepted
date: 2026-12-03
tags: [deck, qa, windows, processes]
supersedes: []
superseded_by: []
paths: [docs/design/process-records/architecture.md, deck/runs.mjs, deck/tools.mjs, deck/store-codec.mjs, agents/pilot-implementer.md, agents/pilot-qa.md]
---
# The run record keeps QA's scratch deck, and the crew names the Windows pid

Runs that start a deck or a helper from Git Bash took `$!` as its pid, which is the MSYS pid, and stopped or probed the wrong process (audit F1); a QA agent resumed on a parked ticket rebuilt its scratch deck's location from process tables and prose, 4-6 calls a time, because the record held only the deck's URL (audit F5). We decided that `deck_status`'s `qa` refs take `dir` (the scratch deck's absolute store dir), `pid` (an integer above 0, the daemon's Windows pid) and `command` beside `branch`, `worktree` and `url`, each refused by name when malformed, and that `qa.dir` is a structured path of the store. The three new refs are optional on write (A2), so the 172 of 173 `run.json` files without them still seed a scratch deck through `recordFields`. `command` is held to `pilot deck --scratch` followed only by `--port`, `--seed-run` or `--seed-store`, a port of digits and a seed path of letters, digits and `_.:\/-` with no leading dash, an allowlist rather than a list of refused metacharacters, since PowerShell evaluates `(…)` and `@(…)` and Bash expands `{a,b}` (A3), because a resumed QA executes it from a file anyone with the worktree can edit. QA sends a `qa refs:` line and its addressee writes it with `deck_status` (A1); QA is not granted the tool. The port lookup the crew is taught is PowerShell's `Get-NetTCPConnection`, not `deck/procs.mjs`, whose CIM table has no ports (L2), and no `/proc/$!/winpid` advice is given, since a probe found it naming the bash wrapper (L3). The pid paragraph goes in the implementer and QA only, beside the shared stop rule (L4).

Rejected: required new refs (refuses every older seed); free command text (an execution channel); granting QA `deck_status` (two writers of one record); ports in `processTable` (a second reader nobody else needs); the pid paragraph in all 20 definitions carrying the stop rule (no evidence other roles start processes).

**Consequences**: a writer may omit the scratch refs, so the rule that QA sends them lives in prose and its pin; a hand-typed command variant, a quoted path or a path with a space is refused and must be re-sent in the printed form.
