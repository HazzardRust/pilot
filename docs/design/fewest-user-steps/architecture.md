# fewest-user-steps: walkthroughs scoped to what is reviewed, Human steps short, current and checked

## Overview

- **What changes**: The deck refuses a review walkthrough that hands you a command or names an address without saying what it is, whoever posts it. The posting agent starts what you need first. The pilot owns Human steps and strikes done or moot ones before Gate 2. You can tick steps off in the browser and the window app, which also shows a walkthrough's shell and a report's steps. Any command you are handed comes fenced, with its shell named.
- **Why**: A walkthrough handed over a failing command and an unexplained `localhost:3242` (#267). About 20 Human steps were listed when 5 were owed (#268). The window app hid steps (#269).
- **What you'll notice**: Fewer walkthrough steps, on something already running; Human steps list only what is owed, as `<n> of <m> owed`.
- **Can it be undone**: Two-way door. A revert leaves stored ticks and strikes as unused fields.

## 1. Problem

#267: "we need a bias towards minimising the number of user steps needed, especially commands and routine work. the human steps should be scoped towards what is actually being reviewed." The user met a walkthrough with a command an agent had never run, which failed, and asked "what is this?" about `localhost:3242`.
#268: "whoever writes them (i think it is the lander), their goal should be to shorten the list as much as possible." Nobody owns the list, nothing leaves it, and the user cannot tick a step.
#269 (merged ticket itm_9c783a458fd1): "where the hell are the steps?" in the window app.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A review walkthrough (one with `slice` set, or QA's) whose step holds a command is refused by the deck, whoever posts it. A wizard stage (no `slice`) is not checked. *practitioner: technical writer: replay the real failing item* | `walkthrough-shape` test with a fixture rebuilt from #267's item itm_2a295443fefe | one refusal naming the step and `node`; at most zero command steps reach the user in a review walkthrough; a wizard stage with the same step posts |
| 2 | A review walkthrough with an http(s) `url` names that url's `host:port` in its body, where a clause says what it is. The deck refuses one that does not. | same test file | one refusal naming `localhost:3242`; at most zero unexplained addresses in the scratch run's review walkthroughs |
| 3 | One walkthrough rule, read by QA and the short-path pilot. A behaviour an agent verified goes in the checks table as verified, never as a step. The poster runs what the `url` needs with the exact command, GETs it, and quotes command and status in its report. No step asks the user to start anything. | `skills/pilot-walkthrough/SKILL.md` pinned by `pilot-agents.test.mjs`; QA's scratch run report | report shows the command and an HTTP status; 0 start-the-app steps; steps no more than the spec lines needing eyes |
| 4 | The pilot owns a ticket's Human steps. It records a step only when no agent can do it. Before Gate 2, and whenever one goes moot, it re-checks each step: it does it itself if it can, checks named paths and PRs exist, and strikes done, moot, superseded or duplicate ones with a why (`deck_status` `strike`). A struck step is absent from the thread and listed with its why in the closing report. *practitioner: SRE runbook owner: every strike carries its evidence* | `human-steps-strike` test; definition pins; a seeded step naming #268's missing `scripts/gcp/13-backup-alert.ps1` on the scratch run | thread at landing lists 0 struck steps; report lists each with a why |
| 5 | In the HTML deck each step of a Human steps thread can be ticked and unticked. It stays ticked after a reload. The thread and its home card say `<n> of <m> owed`. | `human-steps-tick` test on the store and route; scratch deck in a browser | tick, reload: still ticked, `done` in the store; after 1 of 3 ticked the card reads 2 of 3 owed |
| 6 | The same tick, and the owed count, in the window app. | Rust test on the thread and queue regions; scratch deck in Rune | 1 tick in Rune shows in the HTML deck after 1 reload, and 1 untick back |
| 7 | *(merged #269)* The window app draws a walkthrough's `shell · dir` before each command step, and a report's steps and URL, as the HTML deck does. No other kind's view changes. | `view-thread` test; Rust test | 4 walkthrough fields and 1 report fixture drawn; a question's and a gate2's view unchanged |
| 8 | *(user, itm_5619077251d0)* Any command, script or code an agent hands the user sits in a fenced block, copyable whole, with its shell named: wizard stages, questions, chat replies. A Human step, being one line, holds it as a code span after a shell word (A8). The deck refuses an unfenced command in a wizard stage's body or a Human step (A9). | `fenced-commands` tests; prompt pins; QA's scratch run, whose wizard stage has the four parts of L9 in order | at most zero unfenced commands in the run's wizard stage and Human steps thread; one refusal per unfenced line; 4 of 4 parts in order |
| 9 | *(user, itm_0bfcf27836de)* Every fenced block the deck shows (thread bodies, replies, walkthrough and wizard stages) has a Copy button, in the web deck and the window app, that puts the block's exact text on the clipboard: no fence, no shell tag, no trailing newline. A Human step's code span gets the same button (A11). Inline code in prose gets none (A12). | `copy-code` tests in both; scratch deck look | a 2-line PowerShell block read back from the clipboard equal to the block, in both views |

*Cannot mean here*: the deck cannot tell that a step re-checks something already verified; only the rule (3) and QA's checks table can. A step ticked is not verified by an agent: the tick is the user's word.

## 3. Findings

- Walkthrough shape: `deck/walkthrough-shape.mjs` `stepCommandWord` (:20-46) recognises a command in a step four ways. (i) A code span's first word is one of 20 command words, or the span starts with `$`, `$env:`, `./` or `.\`. (ii) The step holds a `NAME=value` assignment or `$env:`. (iii) The instruction starts with a command word and a space, case-sensitive, after an optional `Check:` / `Run:` / `Try:` / `Verify:` / `Type:` / `Then:` label. (iv) The step holds `&&`. It is applied only to `authorKind === 'qa'` (`store-items.mjs:144`). #267's walkthrough was the short-path pilot's (`skills/pilot-concluding/SKILL.md:86`), so it was never checked.
- False positives: `**Done**`, `Set the theme`, `pilot:` and a path span `deck/ui/x.mjs` all pass. A path span starting `./` is caught wrongly; the refusal names step and word, and the poster drops the `./`. A false negative: a bare `docker compose up` outside a span.
- QA's procedure already says "nothing your gate or read-only pass already checked" and "left running" (`agents/pilot-qa.md:149-165`). The short-path pilot has no such rule.
- Window app: #254 (e43b9d72, on the base, not in installed 0.9.19) already draws a walkthrough's url, login, dir and steps (`deck/view/thread.mjs:154` `walkthroughOf`, `deck/rune/src/regions/thread.rs:505,648`). Missing: `shell`, the command-step `shell · dir` line (HTML: `render-parts.mjs:177`), and the report kind.
- Human steps: the pilot is the one writer (`agents/pilot.md:326`, `deck_status` `step` → `runs.mjs:723` `withHumanStep`, append-only, at most 20). The deck posts the thread once at landing (`closing-report.mjs:273` `postFilled` → `stepsOf` → `store-steps.mjs:58` `postSteps`). Steps are stored as `{ text }` "so a later tick is a field" (ADR 0202 L5). Done closes thread and ticket (`doneOn`); nothing reopens it (ADR 0202, 0233).
- The lander is not a fit owner: it runs headless on a fixed allow list with no `deck_status`, `gh` or `git` (`deck/lander.mjs:41-53`).
- Line bar: every deck file is at most 800 lines (`deck/test/facades.test.mjs`). `server-routes.mjs` and `store-runs.mjs` are at 799, `store-items.mjs` at 792, `runs.mjs` at 785. The pattern for a new route is its own module (`deck/exit-route.mjs`).
- Overlap: queued code-review-overhaul, long-wait cache and grilling levels touch none of these files (grilling levels landed at the base, 7dcfb9a3). feat/handoff-rate touches only `deck/server-tools.mjs`, which no slice here owns. feat/cloudflare-security-audit edits `agents/pilot.md:145-149` (not S4's :326) and `skills/pilot-concluding/SKILL.md` step 7 and :92, next to S4's and S6's step-9 lines. Whichever lands second takes a plain merge there (notes.md).

**Seams** (deepening pass):

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Human steps store | `postSteps`, `doneOn`, `tickStep(id, n, done)` in `deck/store-steps.mjs` | the tick's field and its refusals | in-process |
| Step route | `stepRoute(request, response)` in `deck/step-route.mjs` (new), `POST /step` | the form parse and the 303, out of `server-routes.mjs` (line bar) | in-process |
| Record steps | `withHumanStep(fields, kept, step, strike)` in `deck/runs.mjs` | strike beside append, one place | in-process |
| Steps of a landing | `stepsOf(record, gate)`, `closingReportOf(…)` in `deck/closing-report.mjs` | dropping struck steps; the report's `Steps struck:` lines | in-process |
| Walkthrough shape | `walkthroughShapeGaps(screens, body, longer, url)` | the url-named-in-body gap beside the command gap | in-process |
| Thread view | `threadView(reads, query)` | `steps.done`, the walkthrough's `where` and `commands`, the report detail | in-process |
| Walkthrough rule | `skills/pilot-walkthrough/SKILL.md` (new), read by QA and the short-path pilot | the procedure's look rules, out of `agents/pilot-qa.md` | prompt text |

Deletion test: each seam above earns its keep, and none is a pass-through. The walkthrough rule is the one fold: today it lives only in QA's definition, and the short path's copy is missing. The fold moves it to one skill, inside S6, under 200 lines. No code fold slice.

## 4. Ubiquitous language

- **Review walkthrough**: a walkthrough with `slice` set (QA's, or the short-path pilot's) asking the user to look at built work. It is not a wizard stage.
- **Owed step**: a Human step neither struck nor ticked.
- **Strike**: the pilot's mark on a recorded step, with a why. A struck step never reaches the thread.
- **Tick**: the user's mark on a thread step. It can be undone and does not close anything.

## 5. Locked decisions

- **L1** Grill depth: forks, the user's choice on itm_6284f705af7c.
- **L2** The command rule is `stepCommandWord`, unchanged; only its gate widens from QA-authored to review walkthroughs. The `./` false positive stands (main, 2026-12-14). Rejected: a new detector, which would split the rule the HTML `shell · dir` line uses.
- **L3** A strike keeps the step in the record with `struck: <why>`, so step numbers stay stable and the report can list it. Rejected: deleting, which renumbers and loses the evidence.
- **L4** Ticks are stored on the thread's step (`done: <ISO time>`). Strikes are stored on the record's step. The user's mark and the agent's mark live where each writer writes. Rejected: one field on both, which would make the record a second writer of the thread.
- **L5** The tick is a plain form post to `POST /step` behind the deck's trusted-origin check, as `/close` is. It has its own module for the line bar.
- **L7** Trust. `POST /step` sits behind `isTrustedOrigin` (`server-routes.mjs:107`), as `/close` does. `tickStep` takes only an open `steps` item and an integer `n` in range. It does no repository check: the deck's page serves every repository, and `/close` does none either. `tickStep` is the only writer of `done`. `postSteps` copies `text` alone (`store-steps.mjs:84`), and `deck_post` refuses kind `steps` (ADR 0202 L3), so no agent sets a tick. A `strike` is the pilot's alone, refused for any other stamped author kind (`server-tools.mjs:494-497`, as the architect's barred list is). Its `why` is one line of 1-300 characters with credentials refused. It reaches the report through `said()` and the HTML markdown renderer, which escapes it, and Rune draws text only. Rejected: `fromOwnPage` for `/step`, stricter than `/close`, which closes more.
- **L9** A command stage has four parts, in order (the user, itm_0bfcf27836de: "this image shows what an ideal step in a walkthrough should look like. can we just have it as an exemplar rather than 1 shot?"). (1) A bold title, `Step <n> of <m>: <goal in plain words>`. (2) One fenced block holding only `cd <absolute dir>` and the command, tagged with its shell. (3) At most a few bullets on what the user will see and must do while it runs, an expected error named with its reason. (4) One closing line: `It worked when … . Reply with …`. The wizard skill names the four parts as the shape and gives the user's `Step 4 of 7: copy the data to Neon` stage as its one illustration, its repository names marked as illustration only. The shared walkthrough rule (S6) takes parts (1) and (4) for a batch step. Reading noted: "exemplar rather than 1 shot" means the shape is taught by its named parts with one illustration, not by a lone example copied verbatim. Line 1 stands: a review walkthrough still has no command step.
- **L10** Copy writes the clipboard only on the user's press, with text taken from the stored item's source (the fence's lines, or the step's span), never from rendered HTML or drawn text. Today neither view has a copy button: the web deck has no clipboard code (`deck/ui/`), and Rune copies only a selection (`deck/rune/src/thread_table.rs:157`).
- **L6** The window app gets per-step `commands: boolean[]` and `where` from the view. Rejected: porting `stepCommandWord` to Rust (two copies of one rule).
- The run's ADR is `docs/adr/NNNN-fewest-user-steps.md` (ADR NNNN); the landing numbers it. It amends ADR 0090 (command check scope), ADR 0202 (owner, tick, strike) and ADR 0280 (the procedure's home).

## 6. Assumed decisions

- **A1** The Human steps owner is the pilot (default), not the lander. Tradeoff: the pilot's prompt grows a pass before Gate 2. Rejected: the lander. It needs `deck_status`, `gh` and `git` added to a headless allow list (a trust-boundary change), and it lacks the run's context to judge a step moot.
  Verdict: stands — the user's "i think it is the lander" was a guess at today's writer; the lander's deny list holds deck_ticket and its allow list no deck_status, checked in deck/lander.mjs
- **A2** When every step is ticked, nothing closes; Done stays the one close. Tradeoff: one press per ticket. Rejected: the last tick closes thread and ticket, since a close has no Reopen. Question itm_d9b8682355cc. Answered: the user chose "Keep Done" (2026-12-14).
  Verdict: stands — the user chose Keep Done on itm_d9b8682355cc
- **A3** A review walkthrough is told from a wizard stage by `slice` being set, or by QA's authorship. Tradeoff: a poster that omits `slice` escapes the check, which the rule (3) and the pilot-agents pin guard. Rejected: by author alone, which would catch the pilot's wizard stages, which rightly carry commands.
  Verdict: stands — wizard stages rightly carry commands, and no queued ticket changes who posts a review walkthrough
- **A4** The url check is "the body names the url's `host:port`", with no new field. Tradeoff: the deck checks the address is named, not that the clause explains it; the reviewer and QA read that. Rejected: a new `urlIs` field across the schema, store, HTML and Rune.
  Verdict: stands — a new field would touch the walkthrough shape the merged window-app ticket just drew
- **A5** One steps thread per ticket stays; #268's one-per-repository idea is out of scope. Tradeoff: a cross-ticket step still shows per ticket.
  Verdict: stands — per-repository steps is not in the user's words on #268
- **A6** No step-count cap on walkthroughs (ADR 0090 L6 stands); the rule bounds steps by spec lines needing eyes.
  Verdict: stands — spec 1 and 3 shorten the list by what is asked, not by a cap

- **A8** A Human step's command is an inline code span after a shell word (`In PowerShell: `...``), with no schema change. Tradeoff: a long command is one line of at most 300 characters. Rejected: a multi-line `command` field on a step. Question itm_5398f35f5f7c. Answered: the user chose "Inline" (2026-12-14).
  Verdict: stands — the user chose Inline on itm_5398f35f5f7c
- **A9** The deck refuses an unfenced command only in a wizard walkthrough's body and a Human step, where commands are expected. Questions and chat replies get the rule in the prompt only. Tradeoff: a question can still carry a bare command. Rejected: refusing question bodies, where prose such as `git push was refused` at a line's start would be a false positive.
  Verdict: stands — the user asked for a directive; a refusal on prose would block chat replies on false positives
- **A7** QA's environment: a scratch deck on this machine with its own `PILOT_DECK_DIR` and port, the web deck in a browser, and the window app built from the branch. The live deck on 4321 is not touched. Question itm_60e1a456238c. Answered: the user chose the default, scratch deck + window app from the branch (2026-12-14).
  Verdict: stands — the user chose Scratch deck + window app on itm_60e1a456238c

- **A10** Copy goes in both views, the web deck and the window app, because the user reads in both. Tradeoff: two slices, one of them Rust. Rejected: web only.
  Verdict: stands — the user's own tickets on this run are about the window app, so a web-only button would miss where they read
- **A11** A Human step's code span (A8) gets the same Copy, with no schema change: the step text is parsed for its span at render. Cost: about 30 lines across S9 and S10, and S10 comes after S7. Rejected: out of scope, since the step's command is what the user copies most.
  Verdict: stands — Inline was chosen on itm_5398f35f5f7c, so the step's span is the command the user copies; no schema change
- **A12** Inline code in prose gets no Copy. Tradeoff: a path in prose is copied by selection. Rejected: a button on every span, which is noise.
  Verdict: stands — the user asked for the button on embedded code blocks, not on every code word

## 7. Out of scope

One steps thread per repository (A5); a session-start sweep of open steps threads; re-probing a parked walkthrough's url on resume beyond QA's existing `/api/health` check; unstrike; agent verification after a user's tick; wizard stage shape; a deck probe of the url at post time (the deck would make network calls from a typed string). A multi-line `command` field on a Human step (A8).

## 8. Slices

Width 4; longest stem 4

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A human step can be ticked in the browser | 5 | `deck/store-steps.mjs`, `deck/store.mjs`, `deck/step-route.mjs` (new), `deck/server-routes.mjs`, `deck/view/thread.mjs`, `deck/ui/render-cards.mjs`, `deck/ui/deck.css`, `deck/test/human-steps-tick.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | A human step can be ticked in the window app | 6 | `deck/rune/src/act.rs`, `deck/rune/src/regions/thread.rs`, `deck/rune/src/regions/queue.rs`, `deck/view/queue.mjs`, `deck/rune/tests/deck/thread_steps_tick.rs` (new), `deck/rune/tests/deck/main.rs`, `deck/test/view-steps.test.mjs` | S1 (`threadView` `steps.done`, `POST /step`) | `pilot:rust-reviewer`, `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | A struck step leaves the Human steps thread | 4 | `deck/runs.mjs`, `deck/store-runs.mjs` (:576 in place), `deck/tools.mjs`, `deck/server-tools.mjs` (:494-497), `deck/closing-report.mjs`, `deck/test/human-steps-strike.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | The pilot keeps the steps list short | 4 | `agents/pilot.md` (:326-330), `skills/pilot-concluding/SKILL.md` (step 9), `scripts/test/pilot-agents.test.mjs` | S3 (`deck_status` `strike`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 | The deck refuses a command or an unexplained address in any review walkthrough | 1, 2 | `deck/walkthrough-shape.mjs`, `deck/store-items.mjs` (:143-146 in place), `deck/test/walkthrough-shape.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S5](slices/S5.md) |
| S6 | One walkthrough rule for QA and the short path | 3 | `skills/pilot-walkthrough/SKILL.md` (new), `agents/pilot-qa.md` (§ The procedure), `skills/pilot-concluding/SKILL.md` (:84-87), `scripts/test/pilot-agents.test.mjs`, `scripts/test/qa-preview.test.mjs`, `docs/adr/NNNN-fewest-user-steps.md` (new) | S4 (`pilot-concluding/SKILL.md`, `pilot-agents.test.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S6](slices/S6.md) |
| S8 | Every command the user is handed is fenced, with its shell named | 8 | `agents/pilot.md` (§ Writing to the user, :326 sentence), `skills/wizard/SKILL.md` (:52-61), `deck/walkthrough-shape.mjs`, `deck/store-items.mjs` (:143-146 in place), `deck/runs.mjs`, `deck/test/fenced-commands.test.mjs` (new), `scripts/test/fenced-commands-prompts.test.mjs` (new) | S3 (`runs.mjs`), S4 (`agents/pilot.md`), S5 (`walkthrough-shape.mjs`, `store-items.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S8](slices/S8.md) |
| S9 | A fenced block in the web deck has a copy button | 9 | `deck/ui/markdown.mjs`, `deck/ui/js/copy.mjs` (new), `deck/ui/js/deck.mjs`, `deck/ui/render-cards.mjs`, `deck/ui/deck.css`, `deck/test/copy-code.test.mjs` (new) | S1 (`render-cards.mjs`, `deck.css`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S9](slices/S9.md) |
| S10 | A fenced block in the window app has a copy button | 9 | `deck/rune/src/theme.rs`, `deck/rune/src/thread_table.rs`, `deck/rune/src/regions/thread.rs`, `deck/rune/tests/deck/copy_code.rs` (new), `deck/rune/tests/deck/main.rs` | S2 (`thread.rs`), S7 (`thread.rs`, `main.rs`) | `pilot:rust-reviewer`, `pilot:security-reviewer` | [S10](slices/S10.md) |
| S7 | The window app shows a walkthrough's shell and a report's steps | 7 | `deck/view/thread.mjs`, `deck/test/view-thread.test.mjs`, `deck/rune/src/regions/thread.rs`, `deck/rune/tests/deck/thread_walkthrough.rs` | S1 (`deck/view/thread.mjs`), S2 (`thread.rs`) | `pilot:rust-reviewer`, `pilot:typescript-reviewer` | [S7](slices/S7.md) |

S1 is the walking skeleton: a tick goes from a browser press through the route and the store into the thread view and back after a reload.

- red team: S1 adds an import and a route line to `server-routes.mjs`, which is at 799 of 800. S1 must end at most 800 lines there, so it shortens one existing line pair; S1's Prohibited forbids raising the bar.
- red team: the security probe (main, 2026-12-14) found no author gate on `strike` and no pin that a post cannot carry `done`. S3 now owns `server-tools.mjs:494-497` (793 lines; feat/handoff-rate's hunks are at :349-366, so no conflict). S1 pins the post.
- red team: S8 shares `agents/pilot.md`, `runs.mjs`, `walkthrough-shape.mjs` and `store-items.mjs` with S3, S4 and S5, so it comes after all three. It pins prompts in its own test file, so it does not wait on S6 (`pilot-agents.test.mjs`) and the longest stem stays 3.
- red team: S8's body check reuses `bareCommand`, which reads a line starting with a command word and a space. It is applied only where commands are expected (A9), so prose like `git push was refused` in a question is never refused.
- red team: S10 shares `thread.rs` with S2 and S7, which makes the longest stem 4 (S1→S2→S7→S10). If rune-kit's markdown has no per-block hook, S10 draws fences from the source itself, as `thread_table.rs` already does for tables.
- red team: S3 cannot add lines to `store-runs.mjs` (799). The strike rides `:576`'s one call to `withHumanStep`, changed in place, and the check lives in `runs.mjs` (785).
- red team: S5's widened gate breaks `walkthrough-shape.test.mjs`'s QA fixtures that carry a `url` but no host in the body. S5 owns that file. No other test posts a QA or `slice`-set walkthrough with a `url` (grep of `deck/test`, `scripts/test`).
- red team: S4 and S6 both edit `pilot-concluding/SKILL.md` and `pilot-agents.test.mjs`, so they were side by side on a shared file; S6 now comes after S4.
- red team: `renderHumanSteps` also draws a closed thread (`render-pages.mjs:484`). S1 draws ticks there read-only, with no form, pinned.
- red team: Rune's `Steps` struct takes `texts` only. S2 adds `done` with `#[serde(default)]`, so an older deck's view still parses.
- red team: S3's overflow fold in `stepsOf` counts only unstruck steps, so 20 recorded with 5 struck posts 15 plus the main-PR step, with no pointer line.

## 9. Acceptance evidence

On a scratch deck (A7: own store dir and port, browser plus Rune built from `feat/fewest-user-steps`; live deck untouched) and a small real ticket run under `claude --plugin-dir`:
1. A walkthrough rebuilt from #267's item is refused for its command and for `localhost:3242`; its fixed version opens on a running app with no start step (spec 1, 2, 3).
2. The scratch run's record holds a step that went moot; the pilot strikes it with a why before Gate 2 (spec 4).
3. At landing the Human steps thread lists only owed steps, and the closing report lists the struck one with its why (spec 4).
4. Tick a step in the browser, reload: still ticked, `2 of 3 owed`. Untick in Rune: the browser shows it after reload (spec 5, 6).
5. The run's wizard stage and Human steps carry every command fenced, or spanned after its shell. The stage reads title, block, bullets, then the closing line (spec 8, L9).
6. A two-line PowerShell block copied with Copy, in the browser and in Rune, pastes back equal (spec 9).
7. In Rune, a wizard walkthrough's command step shows `PowerShell · <dir>`, and a report shows its steps (spec 7).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 5 |
| S2 | planned | – | – | – | S1 | 6 |
| S3 | planned | – | – | – | – | 4 |
| S4 | planned | – | – | – | S3 | 4 |
| S5 | planned | – | – | – | – | 1, 2 |
| S6 | planned | – | – | – | S4 | 3 |
| S7 | planned | – | – | – | S1, S2 | 7 |
| S8 | planned | – | – | – | S3, S4, S5 | 8 |
| S9 | planned | – | – | – | S1 | 9 |
| S10 | planned | – | – | – | S2, S7 | 9 |
| feature | planned | feat/fewest-user-steps | – | – | S1-S10 | 1-9 |
