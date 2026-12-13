# deck-shows-every-ask: walkthroughs in small steps, read as typed

## Overview

- **What changes**: A walkthrough opens with a short overview of what you will do. The agent then sends the first few small steps as a message, and the next few each time you reply done. The native deck keeps a walkthrough's line breaks and names a linked list once. It also shows where to go and the full step list.
- **Why**: A walkthrough arrived as one big blurb of text, so the user had to ask for the next step. Questions hidden in a fold while their default ran were fixed by an earlier run; this one closes that issue.
- **What you'll notice**: Each walkthrough reads as an overview followed by three steps at a time. Line breaks stay where they were typed. "Differences:" appears once.
- **Can it be undone**: Two-way door. A revert brings back the old walkthrough shape. No stored data changes.

## 1. Problem

#254: a QA walkthrough came to the user as a wall of text. The user said "the header should have an overview, a general understanding of the steps that will be completed. then, the first message on the walkthrough thread should be an agent telling the user what the first few SMALL steps are", and later "that is too much to read - give me the next step for me to do". On the same thread, the native deck (Rune) merged eight typed lines into one paragraph and printed `Differences: Differences: <title>`.

#235: a question folded on home while its 20-minute default ran, and an agent acted on the default. Fixed at 0.9.19 by stuck-stash (below). This run closes the issue.

## 2. Spec

Met before this run, at the base (stuck-stash, PR #237 into `hazzardrust-pilot`, whose `Closes #235` never fired because it did not land on `main`). #235 closes on this landing, citing these:

| Draft | Behaviour | Where it is met | Pin |
| --- | --- | --- | --- |
| 1 | A question on a ticket not in hand is a home card, never folded | e33e3fe5: `deck/status.mjs:500-501` `ASKING_KINDS`; HTML home `render-pages.mjs:279`, Rune queue `view/queue.mjs:81` | `deck/test/nothing-hidden.test.mjs` |
| 2 | The default clock runs only on a question that is shown | follows from 1; the clock still starts at `postedAt` (stuck-stash spec 4, locked) | as 1 |
| 3 | `pilot wait` prints a deck default as `DEFAULT`, not `REPLY` | `deck/wait.mjs` `printed` | `deck/test/wait-default.test.mjs` |
| 4 | `deck_post` warns on a question naming a ticket not in hand | moot, since its cause (the fold) is gone; out of scope by the user's choice (A3) | – |

This run delivers:

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A QA walkthrough's body is an overview: what the user will do, in order, one line per stage. Then one line names what was built and the tip, and one line says the checks table is on the feature PR. It carries no evidence. | `agents/pilot-qa.md` § The procedure and `skills/pilot-concluding` step 8 say so, pinned by `scripts/test/pilot-agents.test.mjs`; the scratch-deck walkthrough | overview at most 6 lines, body at most 8 non-blank lines |
| 2 | Straight after posting, QA's first reply on the walkthrough names at most 3 steps, each one action written `where → what good looks like`, ending `reply done`. Each `done` brings the next batch, until the steps run out.. *practitioner: runbook author: one action per step, with the result to see* | definition test; scratch-deck thread | reply 1 at most 3 numbered steps; batch 2 posted after a `done` |
| 3 | On the HTML thread page a QA walkthrough's overview leads. Its full step list sits under it, collapsed as `All N steps`, so the batches in the messages are what is read. A wizard's walkthrough is unchanged. | `walkthrough-render.test.mjs` on `renderThreadPage` | QA: body before steps, and steps inside a closed `<details>` whose summary reads `All 8 steps`; wizard: steps open, body first |
| 4 | Rune draws a thread's body and every message with their single newlines kept, as the HTML page does. | Rust test on Rune's thread `draw` | 8-line body → 8 drawn lines, red before; same for an agent message |
| 5 | A body line `Differences: <id>` reads `Differences:` once where the linked title starts with it. | `view-thread.test.mjs` on `threadView` | `Differences:` count 1 in `body`, red before; a title with no such prefix keeps its full text |
| 6 | *(added: found)* Rune's walkthrough thread shows its URL, login, working directory and step list. The view sends none of them today (`view/thread.mjs:150-175`). | `view-thread.test.mjs`; Rust test; scratch deck in Rune | 4 fields in the view; URL line and `All N steps` drawn |
| 7 | *(added: found)* Rune's chat panel draws an agent's message with its single newlines kept, as the thread does (L3). Today `chat.rs:162-164` keeps them only for the user's lines. | Rust test on the chat region | 3-line agent message → 3 drawn lines, red before |

## 3. Findings

- Questions are no longer folded: see §2, met before. The fold now holds only threads that ask nothing.
- HTML body: `deck/ui/markdown.mjs:355-371` `readParagraph` keeps single newlines as `<br />`, so the HTML thread page has no fault 4. Checked: `renderMarkdown('a\nb\nc')` → `<p>a<br />b<br />c</p>`.
- Rune body: `deck/rune/src/regions/thread.rs:472` draws `th.body` with `theme::markdown`, and rune-kit reads a soft break as a space. `theme::markdown_as_typed` (`theme.rs:485`, via `thread_table.rs:33` `typed_breaks`) was used only for the user's own messages (`thread.rs:542-546`) before this run; after S6 and QA's fixes it draws the body, every thread and chat message, the resolution and an archived reply.
- Ids to titles: `deck/view/thread.mjs:27-31` `linked` writes `[title](/thread/id)` for every held id. The HTML body links no ids. `Differences:` is the walkthrough line QA must carry on a surface plan (`gate2-evidence.mjs:113`, `agents/pilot-qa.md:147`).
- Walkthrough detail: HTML `render-parts.mjs:192-200` `renderWalkthroughDetail` draws dir, URL, login and the steps. `KIND_RENDERERS` gives the walkthrough `detailFirst: true` (`:427`). `render-pages.mjs:443-446` applies it only when the author is QA, and `:477-481` puts the detail above the body (walkthrough-taste L1: so the checks table in the body sat under the steps). The table has since moved to the PR, so L1's reason is gone; ADR 0280 supersedes it. Rune gets none of it (the view's `threadView` has no such field).
- QA's checks table is the `comment`, which goes only to the run record and the feature PR (`server-tools.mjs:369`), never onto the thread. The walkthrough body is capped at 10 non-blank lines (`walkthrough-shape.mjs:47`). Steps may not be commands (ADR 0090).
- In flight: #241 (`feat/steps-thread-explorer`) edits `render-parts.mjs` at :22 and :462-480 and `items.mjs`; `feat/rows-only-tables` edits `markdown.mjs`. This run touches neither hunk nor `markdown.mjs`.

**Seams** (deepening pass):

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Thread view | `threadView(reads, query)` → the `thread` region's data | `linked`'s prefix rule; the walkthrough's detail fields | in-process |
| Rune thread | `regions::thread::draw(v, echo, cx)` | body and message drawing as typed; the walkthrough detail | in-process |
| HTML thread | `renderThreadPage(item, items, …)` with `KIND_RENDERERS` | the walkthrough order; `detailFirst` deleted (deletion test: only the walkthrough used it) | in-process |
| QA procedure | `agents/pilot-qa.md` § The procedure, read by `pilot-agents.test.mjs` | overview and batches | prompt text |

No shallow module is in the path, so there is no fold slice.

## 4. Ubiquitous language

- **Overview**: a walkthrough's body: the stages the user will do, in order, one line each.
- **Batch**: QA's reply naming the next at most 3 steps, ending `reply done`.
- **Step list**: the walkthrough's `screens`, the whole plan, shown collapsed.
- **Read as typed**: single newlines drawn as line breaks.

## 5. Locked decisions

- L1: no code for #235. It closes on landing, citing e33e3fe5 and the stuck-stash `DEFAULT` commit. Rejected: re-pinning tests that already exist.
- L2: the walkthrough keeps `screens` as the full step list, with the look rule (ADR 0090) and the body cap unchanged. Batches are drawn from it, in order. Rejected: dropping `screens`, which would lose the deck's command check.
- L3: Rune draws bodies and agent messages as typed, matching `markdown.mjs`. Rejected: walkthrough bodies only, since the HTML page keeps breaks for every kind.
- L4: the prefix rule is generic: a title's leading `<Word>:` is dropped from the link text when the prose just before the id ends with the same `<Word>:`. Rejected: special-casing `Differences`.
- L5: Rune draws the step list after the messages, under a quiet `All N steps` line, so the batches lead as on HTML. Rejected: above the body, which recreates the wall.
- ADR `docs/adr/0280-deck-shows-every-ask.md`: the overview-and-batches shape (L2, A1); the landing numbers it.

## 6. Assumed decisions

- **A1** QA sends the batches as replies (default). Rejected: the deck reveals `screens` 3 at a time on a Done press, which a test could pin but which is not an agent's message. The tradeoff: prompt-only enforcement, and a QA turn per batch. Question itm_16b80d4dfe42. Answered: the user chose "QA sends batches" (2026-12-12).
  Verdict: stands — the user chose "QA sends batches" on itm_16b80d4dfe42
- **A2** QA runs on a scratch deck (temp `PILOT_DECK_DIR`, own port) with Rune built locally from the branch, never 127.0.0.1:4321. The tradeoff: a second window. Question itm_d0fd5478cf14. Answered: the user chose "Scratch deck + local Rune" (2026-12-12).
  Verdict: stands — the user chose "Scratch deck + local Rune" on itm_d0fd5478cf14
- **A3** draft 4 (the `deck_post` warning) is out of scope. The pilot's question: itm_130c24819130, default "Yes, #254 only". Answered: the user chose "Yes, #254 only".
  Verdict: stands — the user chose "Yes, #254 only" on itm_130c24819130
- **A4** #245's side note (posting a ticket to another repository's deck) is out of scope. itm_87a3be30a23a closed as assumed.
  Verdict: stands — the side note is not one of the issues' asks; the proposal the user pressed Yes on left it out, and no queued ticket holds it

## 7. Out of scope

Draft 4 (A3); #245's side note (A4); the default clock with no deck open (stuck-stash's lock); the `wizard` skill's stage shape; a gate1's or report's detail in Rune; the empty fold's removal (stuck-stash's subtraction candidate).

## 8. Slices

Width 4; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Rune keeps a thread's typed line breaks | 4 | `deck/rune/src/regions/thread.rs`, `deck/rune/tests/deck/thread_breaks.rs` (new), `deck/rune/tests/deck/main.rs` | – | `pilot:rust-reviewer` | [S1](slices/S1.md) |
| S2 | A linked title never repeats the line's prefix | 5 | `deck/view/thread.mjs`, `deck/test/view-thread.test.mjs` | – | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | The HTML walkthrough leads with its overview | 3 | `deck/ui/render-parts.mjs` (:158-200, :427), `deck/ui/render-pages.mjs` (:443-481), `deck/ui/deck.css`, `deck/test/walkthrough-render.test.mjs` | – | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 | QA writes an overview and sends steps in batches | 1, 2 | `agents/pilot-qa.md`, `skills/pilot-concluding/SKILL.md`, `scripts/test/pilot-agents.test.mjs`, `docs/adr/0280-deck-shows-every-ask.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 | Rune shows a walkthrough's URL, login and steps | 6 | `deck/view/thread.mjs`, `deck/test/view-thread.test.mjs`, `deck/rune/src/regions/thread.rs`, `deck/rune/tests/deck/thread_walkthrough.rs` (new), `deck/rune/tests/deck/main.rs` | S1 (`thread.rs`, `main.rs`), S2 (`view/thread.mjs`, its test) | `pilot:rust-reviewer`, `pilot:typescript-reviewer` | [S5](slices/S5.md) |
| S6 | *(added)* Rune's chat panel keeps an agent's typed line breaks | 7 | `deck/rune/src/regions/chat.rs`, `deck/rune/tests/deck/chat.rs` | S1 | `pilot:rust-reviewer` | [S6](slices/S6.md) |

S1 is the walking skeleton: a body posted to a deck, through `threadView`, drawn by Rune with its lines kept.

- red team: S5 first owned `deck.css` to style Rune. Rune takes no CSS, so S3 alone owns `deck.css`, and S3 and S5 share no file.
- red team: S1 and S5 both add Rust test modules through `tests/deck/main.rs`. S5 comes after S1, so the `mod` lines do not conflict.
- red team: S3 deleting `detailFirst` would break a report's order if the report used it. The report has no `detailFirst` (`render-parts.mjs:429`), so its order is unchanged, and S3 pins it.
- red team: `walkthrough-render.test.mjs:26` pins the old QA order (steps before the body table). S3 owns that file and turns the pin over to the new rule. The wizard pin at `:35` stays as written.
- red team: S4's body bar of 8 lines sits under the deck's cap of 10 (`walkthrough-shape.mjs:47`), so no deck change and no `longer` is needed.
- red team: in S2, a title holding `:` with no matching prose prefix must keep its full text. That case is S2's second pin.

## 9. Acceptance evidence

On the scratch deck (A2), in a browser and in Rune built from `feat/deck-shows-every-ask`:
1. QA's walkthrough opens with an overview of at most 6 lines (spec 1). In the browser, `All N steps` is collapsed under it (spec 3), and Rune shows its URL and login (spec 6).
2. QA's first reply holds at most 3 steps. `done` brings the next batch (spec 2).
3. In Rune, the real 8-line body from the electrical-sales walkthrough, replayed, draws as 8 lines (spec 4). Its `Differences:` line reads the prefix once (spec 5).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 4 |
| S2 | planned | – | – | – | – | 5 |
| S3 | planned | – | – | – | – | 3 |
| S4 | planned | – | – | – | – | 1, 2 |
| S5 | planned | – | – | – | S1, S2 | 6 |
| S6 | planned (added) | – | – | – | S1 | 7 |
| feature | planned | feat/deck-shows-every-ask | – | – | S1-S6 | 1-7 |
