# handoff-rate: the deck shows how often hand-offs happen

## Overview

- **What changes**: The deck gets a Hand-offs panel. It shows how many session hand-offs happened each day and how each one ended, plus the crew hand-offs per day and per ticket. Each new hand-off also records how full the session's context was when it handed off.
- **Why**: Hand-offs are logged, but nothing on the deck counts them. On 2026-12-05 there were 41 by local day, against 1 to 11 a day before that, and the only way to see it was to count the log by hand.
- **What you'll notice**: A new rail icon opens the panel. It lists one row per day (sent, done, failed, idle, open, crew), then the newest hand-offs, each with its time and token count. A hand-off made under the 225k advisory mark is marked early.
- **Can it be undone**: Two-way door. A revert removes the panel. Trace rows already written keep their `tokens` field, which older readers ignore.

## 1. Problem

"also we need logging for how often handoffs happen; that just needs to be built into the deck" (ticket itm_4ef9baea51dd, source thread itm_0bfcf27836de). `~/.claude/pilot/handoff-trace.jsonl` records every hand-off step since 2026-11-26, but nothing on the deck reads it as a count. Counted by hand on 2026-12-06, by UTC day: 99 pilot hand-offs in 11 days, 1 to 11 a day, then 53 on 2026-12-05, and 5 failed in all.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | The panel lists pilot hand-offs per day: posted, completed, failed, let go, open. Each hand-off falls in exactly one outcome (A4). | A test feeds a trace fixture and reads the counts. On the live deck, the panel's day rows are compared against the §9 hand count. | Every day row equals the hand count, and each day's outcomes sum to its posted. |
| 2 | The same panel counts crew hand-offs per day and per ticket (A5). | A test on a fixture with two tickets. The live per-ticket rows are compared against the trace. | 2 ticket rows with the fixture's counts; live rows equal the hand count (17 crew hand-offs on 2026-12-08). |
| 3 | Each hand-off row shows the token count the session was at when it handed off (A3), or `–` when the trace has none. | A new `posted` trace line carries `tokens`; a test reads it; a live hand-off shows its count on the panel. | The trace and the panel show the same figure for one live hand-off. |
| 4 | *practitioner: SRE.* A hand-off made under the guard's advisory mark is marked early. The mark comes from `marksFor`, never a second literal. | A test with 100,000 and 230,000 token rows. | Exactly the row under the mark is marked. |
| 5 | *security.* The panel shows counts, item and ticket ids, times and token figures only. It never shows a session id, a root path, a title or a body (L2). | A test asserts the region's keys, recursively, on a fixture whose rows carry `session` and `root`. | 0 keys or values outside the allow-list. |
| 6 | Days are the machine's local days (A7). | A test: a row at 23:30 local time lands on that local day. | The 2026-12-05 count is 41 by local (Brisbane) days; the ticket's 53 was by UTC days. |
| 7 | *found issue.* A chain hand-off (`deck/chain.mjs:107`, `postItem` direct) writes its `posted` row like any other. | A test chains one hand-off and reads the trace. | 1 `posted` row for the chained item. |

## 3. Findings

- **The trace writer.** `step(row)` is at `hooks/lib/wrapper-log.js:47-64`. It keeps `at` and only those names from a fixed list that hold strings of 100 characters or fewer. A numeric `tokens` would be dropped, so it needs its own field there.
- **Posted rows.** `deck/server-tools.mjs:363` writes the `posted` row for every `deck_post` of `handoff` or `crew-handoff`. That covers the agent, `pilot handoff` (`scripts/handoff.mjs:221`) and the guard's crew post (`hooks/context-size-guard.js:585`, `hooks/lib/guard-advice.js:55`). The chain's post at `deck/chain.mjs:107` writes no `posted` row (spec 7).
- **Token counts.**
  - The status line keeps the main session's count per directory at `decks[repoKey].tokens` in `~/.claude/context-usage-state.json` (`hooks/context-usage-statusline.js:173-192`).
  - The guard reads it with `entryCount` and `pastAdvisoryAt(dir)` (`hooks/context-size-guard.js:261-293`). The chain calls it through `createRequire` (`deck/chain.mjs:23`).
  - The guard has the co-pilot's count at the crossing (`seen.used`), and that is what posts a crew-handoff.
  - The marks live in `marksFor` (`hooks/context-size-guard.js`, exported): advisory 225,000 and hard 260,000.
- **Trace readers.** There are three readers of the file. `deck/trace.mjs` `rowsOf` is not exported on the base; feat/handoff-trace adds `traceRows()`. `deck/archive-kinds/trace.mjs` reads through `json-lines.mjs`. `deck/stopper-logs.mjs` has `readLog`. The archive already lists trace rows one at a time, with no counts.
- **Live trace on 2026-12-08.** 1,736 rows and no `.old` yet.
  - Pilot hand-offs: 112 items and 112 posted. Steps: 104 handed, 109 resolved, 6 failed, 7 letgo, 3 woken.
  - Crew: 17 `crew-handoff` items posted, every one with a ticket. There are also 805 `stopped`, 155 `granted` and 93 `spawned` rows that belong to no item.
  - Row keys seen: `at, step, version, root, kind, ticket, session, agent, item`. There is no repo field, so the trace cannot be split per deck (A6).
- **Surface.**
  - `pilot deck` opens Rune when its binary is built or verifies, and the web page otherwise (`bin/pilot.mjs:437-443`).
  - Rune draws side panels from `/api/view` regions: `REGIONS` (`deck/view/index.mjs:26`), `PANELS` (`deck/rune/src/layout.rs:68-75`) and `content()` (`layout.rs:236-258`). The nearest panel is Closing reports (`deck/view/reports.mjs`, `deck/rune/src/regions/reports.rs`).
  - Every region runs on every `/api/view` request (`index.mjs:31-38`), and `index.mjs`'s header says the view reads no file but usage. That is why there is L6.
- **Line bars.** `deck/server-tools.mjs` is at 759 of 800 (`deck/test/reports-out-of-start.test.mjs:109`). `hooks/context-size-guard.js` is at 762 of 800 (`scripts/test/line-bar.test.mjs`). `deck/view/*.mjs` is not scanned.
- **Parallel runs.**
  - feat/handoff-trace (parked red) edits `step()` with the `reason` field and `deck/trace.mjs`. This design does not touch `deck/trace.mjs`, and its two-line hunk in `step()` is named in notes.md.
  - feat/stuck-stash owns `deck/ui`, `deck/store-items.mjs`, `deck/server-wait.mjs` and `deck/stash.mjs`. None of them is owned here.
  - statusline-token-count (landing) touches `hooks/lib/guard-status.js`, which is not owned here either.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Rate (`deck/handoff-rate.mjs`, new) | `rateOf(rows, { dayOf, early }) → Rate`; `handoffRate(dir) → Rate` | day cutting, the outcome rule (A4), the crew and ticket counts, the early mark, the allow-list (spec 5), the size+mtime cache (L6) | in-process (pure) + local-substitutable (store dir) |
| Region (`deck/view/handoff-rate.mjs`, new) | default `({ reads, query }) → Rate` | nothing: the codebase's one-module-per-region pattern (L5 of rune-deck-ui) | in-process |
| Count (`hooks/context-size-guard.js`) | `countAt(dir, snapshot?) → { used, size, at } \| null`; `pastAdvisoryAt` re-expressed on it | the lookup by `samePath` and `entryCount` that `pastAdvisoryAt` did inline | local-substitutable (state file) |
| Posted row (`deck/posted-step.mjs`, new) | `postedStep(item, { tokens? })` | the `posted` write that two callers need (server-tools, chain) and the token choice (L4) | in-process (writes through `step`) |
| Trace row (`hooks/lib/wrapper-log.js`) | `step(row)`: also keeps `tokens` when it is a safe integer from 0 to 10,000,000 | nothing new | local-substitutable (file) |
| Panel (`deck/rune/src/regions/handoff_rate.rs`, new) | `draw(v: &Value, cx) → El` | parsing that defaults to empty on a bad region, as `usage.rs` does | in-process |

Deletion test:

- **`rateOf` deleted**: the counting would spread into the region and the panel. It earns its keep.
- **`countAt`**: it serves two callers, the chain and the posted row. It earns its keep, and folding `pastAdvisoryAt` onto it removes the duplicate lookup.
- **`postedStep`**: it serves two callers. It earns its keep, and it is the seam where spec 7's hole closes.
- **The region**: shallow, but kept as the codebase's pattern.
- **Not folded**: the three trace readers. Folding them would mean editing `deck/trace.mjs`, which collides with feat/handoff-trace (L5). `rateOf` reads through `json-lines.mjs`, which is already shared.
- **Fold slices**: none. `countAt` and `postedStep` are created by S3, which delivers spec 3 and spec 7 through them, so neither is a pure fold.

## 4. Ubiquitous language

- **Hand-off**: one `handoff` item (pilot) or one `crew-handoff` item (crew), keyed by its item id across its trace rows.
- **Outcome**: the one bucket a pilot hand-off falls in: failed, let go, completed or open (A4).
- **Token figure**: the `tokens` field of a hand-off's `posted` row: the handing session's context count when it was posted.
- **Early**: a token figure under `marksFor(null).advisory`.
- **Rate**: the region's payload: `days`, `tickets` and `handoffs`.

## 5. Locked decisions

- **L1 Grilling depth is forks.** This is the user's answer on itm_aabf4fd199a8, not an assumption.
- **L2 The panel shows counts, ids, times and token figures only** (the user's standing rule: deck and user text stay out of the trace). `rateOf` builds its output from an allow-list, so no `session`, `root`, `agent`, title or body reaches it. Rejected: passing rows through and filtering in Rust, which would put session ids on the wire.
- **L3 The trace is the one source.** The panel reads `handoff-trace.jsonl` and its `.old` from the store dir, never the deck items. Settled items move to month files, and failed or let go exists only in the trace (ADR 0208).
- **L4 The token figure is the count the deck records at the `posted` write. An agent's value is never taken.**
  - For a `handoff`, the deck reads the guard's per-repo count: `countAt(item.repo)`, used only when its `at` is within 10 minutes (A9).
  - For a `crew-handoff`, the deck takes `tokens` from the post's arguments. Only the guard sends it, over the bearer-authenticated `/api/tool`.
  - `tokens` is not added to the MCP `deck_post` schema, but a tool's schema is advice to the model, not a guard (`deck/client.mjs:356-361`). What refuses an agent's `tokens` is the client's strip: `withSessionIdentity` sends every `deck_post` with `tokens` undefined (`deck/client.mjs:328`). A `tokens` argument on a `handoff` post is ignored as well.
  - The argument is stripped before the store, as `run` is.
  - Rejected: stamping `tokens` in `hooks/deck-author.js` through `updatedInput`. That voids auto-mode review of the other calls in the same response (author-passthrough spec 1).
- **L5 `deck/trace.mjs` is not touched.** feat/handoff-trace rewrites it. `rateOf` reads through `deck/archive-kinds/json-lines.mjs`.
- **L6 The rate is cached on each file's size and mtime.** Every region runs on every `/api/view`, and two files of up to 512 KB would otherwise be parsed on each poll. `index.mjs`'s header is amended to name the trace.
- **L7 Early is judged against the 1M-window advisory mark** (`marksFor(null)`, 225,000), not the session's own window: the trace holds no window. The user's answer on itm_325437cb43b0.

## 6. Assumed decisions

- **A1 Base is `hazzardrust-pilot`, not feat/handoff-trace.** This was set by main. The design needs no field that branch adds: `held` rows are not counted and `reason` is not read. Trade: one two-line overlap in `step()` (notes.md).
  Verdict: stands — feat/handoff-trace is parked red and the deck refuses a gate1 built on it
- **A2 Surface: a Rune side panel only** (question itm_c423443fc866). A new rail icon and `PANELS` row; the web deck gets nothing. Trade: a machine without the Rune binary sees no counts. Rejected: Rune and web (+1 slice of about 150 lines on `deck/ui`, which overlaps stuck-stash).
  Verdict: stands — the user chose Rune only on itm_c423443fc866
- **A3 Token source** (fork B; L4 is the rule this assumes). Default: the guard's per-repo count at the deck's `posted` write for pilot hand-offs, and the guard's `seen.used` for crew. Trade: a pilot hand-off posted from a worktree whose status-line key differs from `item.repo` shows `–`. Rejected: a PreToolUse stamp (voids review), and a separate `tokens` step row (it would change `timeline`'s last step).
  Verdict: stands — a deck-recorded figure keeps author-passthrough's trust line; an agent-passed count would be unreviewed input
- **A4 Outcome rule** (fork C). Failed if any `failed` row. Otherwise let go if any `letgo` row, since an idle hand-off is not a context hand-off. Otherwise completed if `resolved`. Otherwise open. Trade: a let-go hand-off that later woke and resolved counts as let go. Rejected: last-step-wins, which hides idle hand-offs among completed.
  Verdict: stands — one exclusive outcome per hand-off is what makes the day's counts sum to posted
- **A5 A crew hand-off is a posted `crew-handoff` item** (17 to date). Co-pilot respawns (`spawned`, 93) are not counted. Trade: re-spawns with no item are invisible. Rejected: counting `spawned`, which counts grants, not hand-offs.
  Verdict: stands — the user asked how often hand-offs happen, and a spawn is not a hand-off
- **A6 One machine-wide panel, the same on every tab.** The trace has no repo field. Rejected: per deck, which would need a repo on every row (a writer change in hooks) or a join to month files.
  Verdict: stands — the trace has no repo field and no queued ticket adds one
- **A7 Local days.** The deck shows local times (`archive-time.mjs`). Trade: the ticket's UTC hand count (53 on 12-05) reads 41 here; §9's command cuts days the same way the panel does.
  Verdict: stands — the user reads the page in local time; the ticket's 53 was a UTC count and the look's hand count is cut the same local way
- **A8 What the panel lists.** The newest 14 days, the newest 30 hand-offs, and every ticket with a crew hand-off. Totals cover all rows the two files hold, about 5 weeks at today's rate. Trade: older history is gone at rotation (ADR 0208). Rejected: a separate archive of counts.
  Verdict: stands — the trace's own rotation bounds history, and no recorded preference asks for more
- **A9 A count is fresh for 10 minutes.** A status-line entry older than that gives no token figure. Trade: a pilot that idled 10 minutes before handing off shows `–`.
  Verdict: stands — the status line refreshes every 10 s, so 10 min only excludes a session that has gone away

## 7. Out of scope

- A web deck view (unless A2 is overturned).
- Per-deck counts.
- Charts.
- Alerts on a high rate.
- Back-filling `tokens` onto old rows.
- Changing rotation or retention.
- Folding the three trace readers.
- The `held`/`reason` rows of feat/handoff-trace.

## 8. Slices

Width 2; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Pilot hand-offs per day on a Rune panel | 1, 5, 6 | `deck/handoff-rate.mjs` (new), `deck/view/handoff-rate.mjs` (new), `deck/view/index.mjs`, `deck/test/handoff-rate.test.mjs` (new), `deck/rune/src/regions/handoff_rate.rs` (new), `deck/rune/src/regions/mod.rs`, `deck/rune/src/layout.rs`, `deck/rune/tests/deck/handoff_rate.rs` (new), `deck/rune/tests/deck/main.rs` | – | `pilot:typescript-reviewer`, `pilot:rust-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | Crew hand-offs per day and per ticket | 2 | `deck/handoff-rate.mjs`, `deck/test/handoff-rate.test.mjs`, `deck/rune/src/regions/handoff_rate.rs`, `deck/rune/tests/deck/handoff_rate.rs` | S1 (`rateOf`, the panel) | `pilot:typescript-reviewer`, `pilot:rust-reviewer` | [S2](slices/S2.md) |
| S3 | A hand-off's posted row carries its token figure | 3, 7 | `hooks/lib/wrapper-log.js`, `hooks/test/trace-step.test.js`, `hooks/context-size-guard.js`, `hooks/lib/guard-advice.js`, `hooks/test/count-at.test.js` (new), `deck/posted-step.mjs` (new), `deck/server-tools.mjs`, `deck/chain.mjs`, `deck/test/posted-step.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | Each hand-off row shows its tokens, early ones marked | 3, 4 | `deck/handoff-rate.mjs`, `deck/test/handoff-rate.test.mjs`, `deck/rune/src/regions/handoff_rate.rs`, `deck/rune/tests/deck/handoff_rate.rs` | S2 (`rateOf`, the panel), S3 (the `tokens` field of a `posted` row) | `pilot:typescript-reviewer`, `pilot:rust-reviewer` | [S4](slices/S4.md) |

S1 is the walking skeleton: a real trace file, through the cached reader and the region, to a drawn Rune panel.

S1 and S3 share no file and no seam, so they run side by side. S3's only consumer is S4.

red team: the ways this cut could fail.

- **S1's first behaviour, walked against the files.** The fallback arm `_` in `layout.rs` `content()` draws reports. A new panel without its own arm would draw reports silently, so S1's look behaviour names the arm.
- **`PANELS` is a fixed-length array** (`[...; 6]`). S1 owns `layout.rs` alone, and no other slice touches it.
- **`deck/view/index.mjs` is the one shared registry.** It is owned by S1 only.
- **S3 and the line bars.** S3 could have pushed `server-tools.mjs` past 800. The posted write moves into `deck/posted-step.mjs`, so `server-tools.mjs` nets about −1 line.
- **`context-size-guard.js` is at 762.** `countAt` is about 15 lines and `pastAdvisoryAt` shrinks by about 8, which is under the bar. If it is not, S3 stops and asks main.
- **One seam half-built by two slices.** The `tokens` field is written in S3 and read in S4. S4 comes after S3 and tests against a fixture, so it does not wait on live rows.
- **Nothing else found.**

## 9. Acceptance evidence

In the order a user meets it, on the live deck:

1. Open Rune. The Hand-offs rail icon is there, and clicking it opens the panel.
2. Day rows (spec 1, 6). Compare them against this command, which cuts days as the panel does: `node -e 'const fs=require("fs"),p=require("os").homedir()+"/.claude/pilot/handoff-trace.jsonl";const r=[p+".old",p].flatMap(f=>{try{return fs.readFileSync(f,"utf8").split("\n")}catch{return[]}}).flatMap(l=>{try{return[JSON.parse(l)]}catch{return[]}}).filter(x=>x.kind==="handoff"&&x.step==="posted");const d={};for(const x of r){const t=new Date(x.at),k=t.toLocaleDateString("sv");d[k]=(d[k]||0)+1}console.log(d)'`.
3. Crew rows per day and per ticket (spec 2). They match the same command with `crew-handoff`, grouped by `ticket`.
4. A fresh `pilot handoff`. Its row shows the token figure its `posted` line holds (spec 3), and it is marked early when that figure is under 225,000 (spec 4).
5. No session id or path appears anywhere in the panel (spec 5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 5, 6 |
| S2 | planned | – | – | – | S1 | 2 |
| S3 | planned | – | – | – | – | 3, 7 |
| S4 | planned | – | – | – | S2, S3 | 3, 4 |
| handoff-rate | planned | feat/handoff-rate | – | – | S1-S4 | 1-7 |
