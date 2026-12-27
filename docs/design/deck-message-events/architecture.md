# deck-message-events: deck messages say what happened

Ticket `itm_046068ec32f3` · base `hazzardrust-pilot` (db4ac414) · ADR 0295 (`docs/adr/0295-deck-message-events.md`, the landing numbers it)

## Overview

- **What changes**: Every deck message names its event (PR opened, replanned, default taken, landing refused). One rule
  turns it into the thread state, the hook notice and the `pilot wait` line. Messages that ask for nothing wake nobody.
  The user can pause the deck from its home or in chat, and no lane then pushes the pilot to take work.
- **Why**: The label is chosen by who wrote the message. 788 of 1614 stored deck lines read "landing ended short"; 98
  were. 443 that ask for nothing each woke the pilot, and one held its turn at the Stop hook.
- **What you'll notice**: "landing ended short" only for a real short landing. A default taken says so. PR, replan,
  worktree and drift notes stop interrupting the pilot. In a thread, each deck message carries its event's name.
- **Can it be undone**: Two-way door. Old messages are read as they are, with no store rewrite.

## 1. Problem

The deck tells the pilot, and the user through the rail, "a landing ended short" for messages that are nothing of the
kind: a PR opened, a plan re-read, a worktree cleaned up, a question closed on its default. Each also wakes the pilot
though it asks for nothing. It was seen live twice on 2026-12-15 ("worktrees after planned" on itm_d749dad7babf, "feature
PR #279 opened" on itm_968fdd8afead). The second held the pilot's turn at the Stop hook as if the user had answered. Twelve
run records since November log the same friction (grep "landing ended short" in `docs/design/*/run.json`: 12 files).

Merged in (itm_8b6996712b1b): the user said "pause the deck now", but nothing stored it, so the lane guard kept telling
the pilot to take a ticket and start a co-pilot. And `pilot wait` prints a lane-blocked line once and never says it cleared.

## 2. Spec

Lines 1-4 are the ticket's (the user's Yes on itm_d8cdef3b9625). Lines 5-6 are implied by them. Lines 7-8 are merged
itm_8b6996712b1b's (the user's "Merge these" on itm_668a0b813ba1). The pilot accepted 1-8. 19 writers and 19 events (14 waking, 5 quiet after A1's verdict), counted in §3.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | Every deck message carries the event it reports, and one rule (`readDeckLine`) turns it into the thread state. A message with no event reads `deck note`, never a landing. | Test through `threadState`: a ticket ending in the tagged `Replanned at bbe99fa by pilot: unchanged` is not `landing ended short` (before: it is, measured on a fixture); an untagged deck line on a ticket reads `deck note`; a refused landing on a gate2 still reads `landing ended short` (`deck/test/landing-display.test.mjs:39-42` kept). Bar: 0 of the 18 other events read `landing ended short`. |
| 2 | The hook notice names the event and says the one thing to do. It says "answer on its gate2" only for a short landing, and it reads a question closed on its default as a default taken. practitioner: SRE alert design (an alert that wakes names its action). | Test through `notice`: 0 of the 13 other waking events' notices hold "landing" (before: all, seen live on itm_779d90aedb4c and itm_5c6c7a62085c); the default's holds "default"; 14 of 14 waking events carry a non-empty next step. |
| 3 | A writer cannot store a deck message without a known event. A test lists every writer from the source and checks that each event has a label on all three surfaces. | Test: `deckLine` with no event or an unknown one throws, naming it; a source scan finds every `deckLine`/`noteDeck`/`note` call in `deck/*.mjs` (19 at db4ac414), each passing an `EVENT.<name>`; each of the 19 events gives a non-empty `threadState`, notice and `pilot wait` line. |
| 4 | Messages that ask for nothing are stored quiet: they do not wake the pilot or hold its turn at the Stop hook, and it sees them at its next read. Quiet: feature PR opened, replanned, worktrees after a stage, drift with the plan kept, landing progress (A1, verdict: "Drift after this landing" asks the pilot to merge and replan, so it wakes). Every action message still wakes it once. | One test per writer: the 5 quiet events give 0 `pilot wait` replies and 0 Stop holds (before: 1 each; the Stop hold seen live on itm_968fdd8afead); each of the 14 waking events gives exactly 1. practitioner: alert-noise review on the real log: `recount.mjs` on a copy of the store prints at most 98 lines read as `landing ended short` (before: 788 of 1614) and 443 lines no longer waking (27%; the analyst's 476 less 33 drift-after-landing lines). |
| 5 | *implied* A quiet message after the user's reply hides nothing: the reply still holds the turn and the rail still reads as waiting on the pilot. | Test: a user reply, then a quiet note on the same thread: `unanswered` still lists it and `threadState` reads `not picked up yet` (before the quiet shape: `the pilot replied`). Bar: 1 of 1 thread still held. |
| 6 | *implied* `pilot wait` prints a deck message as `DECK <event label>` with its next step, never as the user's `REPLY` (*assumed A6*). | Test through `printed`: an idle line prints `DECK idle`, a default prints `DEFAULT`, a user reply prints `REPLY` (before: `REPLY` for all deck lines, `deck/wait.mjs:131`). Bar: 3 of 3 kinds print their own word. |
| 7 | The user can pause the deck from the deck home, and the pilot sets the same pause when the user asks in chat (*assumed A9*). While it is paused, no lane guard tells the pilot to take a ticket or start a co-pilot. The home shows the pause, and a user reply still wakes the pilot. | Test through `lanesFrom`: with a pause and a queued ticket, `refusal` is null (before: "planning lane empty; … take it first"), so the Stop hook does not block (`hooks/stop-gate.js:379-385`); a user reply during the pause is handed over 1 of 1 times. Look: the home shows "Deck paused" with a Resume control on 2 of 2 clients, the web deck and Rune, and Resume in either clears it in both (A11, verdict). |
| 8 | `pilot wait` says when a lane-blocked line it printed has cleared. | Test through the wait's lane read: a printed refusal, then a take: 1 `lanes clear` line (before: 0, seen live after the take of itm_6f474cbd3bed; `deck/wait.mjs:282-283`). |

The draft's "caught up" is not a writer. It is a line inside `pilot land`'s output, read by its landing's outcome (grep `caught up` in
`deck/*.mjs` outside tests: 0 hits). "Re-cut by this landing" has no writer at db4ac414: its 12 stored lines are history and read `deck note`.

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 1 | old data | A deck line stored before this change, on a ticket | the rail, `deck_read`'s state | `deck note` | read the line; nothing owed | S1 | test |
| E2 | 1 | old data | An old short landing on a gate2 still open (`landing.state` `refused`) | the rail | `landing ended short` | answer on the gate2, as today | S1 | test |
| E3 | 2 | old data | An old default line (`default: true`, no event) | the hook notice | `a question closed on its default` | carry on with the default | S2 | test |
| E4 | 3 | unsupported input | A writer passes an event the table lacks | the writer's thrown refusal, in the deck log or the tool answer | `unknown deck event "<name>"` | add the event to `EVENTS` with its labels | S1 | test |
| E5 | 3 | empty | A writer passes no event | same | `a deck line names its event` | pass an `EVENT.<name>` | S1 | test |
| E6 | 5 | more than one at once | The user replies on a ticket, then the deck writes a quiet note on it | the Stop hook; the rail | the user's reply, held as today; `not picked up yet` | answer the user | S4 | test |
| E7 | 2 | more than one at once | One hook call delivers a deck line and a user reply together | the hook notice | `2 messages on the deck` (before: "the user has answered 2 threads"), each quoted with its own label | act on each | S2 | test |
| E8 | 2 | failure halfway | The hook's open-items read fails | the hook notice | the event's label, read from the reply alone | as for E7 | S2 | test |
| E9 | 4 | interrupted mid-action | The deck restarts mid-landing | the gate2's notice and rail | `landing ended short` with `landing interrupted` | answer on the gate2 | S1, S4 | test |
| E10 | 4 | more than one at once | A daemon still running the old plugin after an update writes untagged lines | the rail and notice | `deck note` | `pilot update` restarts the deck | S1 | look |
| E11 | 1 | at and past a limit | `deck/items.mjs` (799 lines) gains the rule's import | the facades test in the slice gate | `items.mjs has 801 lines` | fold the line; never raise the bar | S1, S4 | test |
| E12 | 6 | old data | A `pilot wait` started before the update reads a tagged line | the wait's output | `REPLY` as before, until restarted | restart `pilot wait` | S3 | look |
| E13 | 7 | repeated | Pause pressed while already paused | the home | `Deck paused since <time>`, unchanged | Resume | S5 | test |
| E22 | 7 | more than one at once | Paused on the web deck while Rune is open | Rune's right strip | `Deck paused since <time>` at its next view read | Resume in Rune | S8 | test |
| E23 | 7 | old data | A prebuilt Rune from before this change against a deck that is paused | Rune's strip | no pause shown; the web deck shows it | update, which fetches the new Rune | S8 | look |
| E14 | 7 | old data | A store written before this change has no pause field | the home; the lanes | not paused; lanes as today | Pause | S5 | test |
| E15 | 7 | interrupted mid-action | The deck restarts while paused | the home; the Stop hook | still paused; no lane block | Resume | S5 | test |
| E16 | 7 | unsupported input | `pilot deck --pause maybe` | the pilot's Bash output | `usage: pilot deck --pause on\|off`, exit 2 | run it with on or off | S6 | test |
| E17 | 7 | failure halfway | The deck is down when the pilot sets the pause | the pilot's Bash output | `the deck is not answering; the pause is not set`, exit 1 | tell the user, start the deck | S6 | test |
| E18 | 7 | more than one at once | The user resumes on the home while the pilot pauses from chat | the home | the last write wins, shown | press again | S5, S6 | test |
| E19 | 8 | more than one at once | A paused deck clears a refusal the wait printed | the wait's output | `lanes clear (deck paused)` | nothing owed | S7 | test |
| E20 | 8 | repeated | One refusal replaced by another, with no clear between | the wait's output | the new refusal; no `lanes clear` | act on it | S7 | test |
| E21 | 7 | at and past a limit | `deck/server-routes.mjs` (795; 797 on feat/deck-media) gains the route | the facades test | `server-routes.mjs has 801 lines` past 800 | the route sits in `deck/pause-route.mjs`; 2 lines in the table | S5 | test |

None found: none; every line has a row.

## 3. Findings

**What exists** (read at db4ac414):

- Thread state: `threadState` (`deck/items.mjs:782-799`) labels any last `from: 'deck'` message `paused` on a question, `awaiting findings` on `REPORT_DUE` (`deck/items-bounds.mjs:48`), else `landing ended short` (`:793`). The rail, `deck_read` (`deck/read.mjs:101`), cards and the digest read it.
- Hook notice: `hooks/inbox-alert.js:59-123` keeps its own copy of the rule. A `from: 'deck'` reply that is not a report is "a landing ended short" and "Answer the landing … on its gate2" (`:68`, `:99`, `:117`, `:123`). It checks neither `kind: question` nor `default`.
- Wait line: `printed` (`deck/wait.mjs:127-131`) prints `DEFAULT` for `default: true`, else `REPLY`. Pinned by `deck/test/idle-wake.test.mjs:140` and `deck/test/landing-wake.test.mjs:62`.
- Wake: a message with an integer `seq` is handed over by `repliesSince` (`deck/store-runs.mjs:105`, which spreads every message field, so a new `event` field reaches the hook and the wait unasked). `from: 'deck'` goes to the pilot whoever owns the item (`deck/store-runs.mjs:134`, `deck/items.mjs:404`).
- Stop hold: `awaitsPilot` (`hooks/lib/deck.js:407-412`) holds on a last `from: 'deck'` message with a `seq`. `unanswered` (`:433-441`) takes another owner's thread when a deck line is last. Both read `lastMessage` (`:388-394`), a CJS copy of `lastSaid` (`deck/items.mjs:435-440`).
- The quiet shape exists: a landing's progress line is `{ from: 'pilot', author: 'deck' }` with no `seq` and "wakes no session" (`landOn`, `deck/store-items.mjs:449-454`; ADR 0111).
- Writers, 19 sites: `deckLine` (`deck/store-stage.mjs:10`) at `stash.mjs:56,107`, `store-tickets.mjs:379,404,430` and `store-items.mjs:412`; `noteDeck` (`deck/store-items.mjs:484`) at `closing-report.mjs:294`, `lander.mjs:227`, `landing.mjs:437,444`, `server-tools.mjs:306,594`, `stalled-waits.mjs:178` and `store-items.mjs:480`, and through `note` in `pr-writes.mjs:74,78` and `run-prune.mjs:58`; and two literals, `landOn` (`store-items.mjs:452-453`) and `takeDefault` (`store-defaults.mjs:46`).
- Measured by the analyst on an exported store copy (`pilot store export`, then a count script): 1614 deck lines, 98 real short landings, 788 labelled one by `threadState`, 476 no-action lines.
- ESM in `deck/` already imports CJS from `hooks/lib/` (`deck/blocked-shape.mjs:9` imports `hooks/lib/blocked.js`), so one CJS module can serve the deck, the hook and the wait.
- Bars: `deck/test/facades.test.mjs:19` caps `deck/*.mjs` at 800 lines. `deck/items.mjs` has 799, `store-items.mjs` 792 (794 on feat/deck-media), `server-tools.mjs` 797 (798). `hooks/lib/` is not capped.
- Lane guard: `lanesFrom` (`deck/lanes.mjs:129-175`) builds `refusal` (take it, co-pilot it, idle) from stored state alone; `lanesOf(repo, deck)` (`:179-182`) reads the store. The Stop hook blocks on `lanes.refusal` from the daemon's record (`hooks/stop-gate.js:243-250,379-385`); `pilot wait` prints it once per text and never says it cleared (`deck/wait.mjs:272-283`). No deck-wide pause exists; stash (`isPaused`, `deck/items.mjs:715`) is per ticket.
- Switch precedent: the home's Weekly alerts toggle posts `/alerts`, page-only through `fromOwnPage` (`deck/server-routes.mjs:79,455-468`), rendered on the right strip (`deck/ui/render-strip.mjs:290`). A route in its own module keeps the table under the bar (`deck/step-route.mjs`, `server-routes.mjs:580`). The store keeps unknown top-level fields (`deck.switches`, `deck/store-core.mjs:757`). `pilot deck --<flag>` is the CLI's deck-control family (`bin/pilot.mjs:432-495`).
- Rune: a Rust client (`deck/rune/`, ADR 0206) draws one server-computed view. Its right strip comes from `stripView` (`deck/view/strip.mjs:15-21`) over `reads` (`deck/view/reads.mjs:28`, where `alerts` is read), is drawn in `deck/rune/src/regions/strip.rs:61-75,482` and posts through `DeckAction::Alerts` → `/alerts` (`deck/rune/src/act_deck.rs:20,35,58`), pinned in `deck/rune/tests/deck/strip.rs`. The pause follows that path.
- Overlaps: feat/deck-media edits `closing-report.mjs`, `server-tools.mjs`, `store-items.mjs`, `server-routes.mjs` (797) and `deck/ui/render-pages.mjs`, none on a writer line (diff grep: 0 writer hits). feat/edge-cases-in-plans and feat/status-line-truth touch none of the files in §8.

**Seams** (deepening pass):

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Deck event rule (`hooks/lib/deck-events.js`, new) | `EVENT`, `EVENTS`, `readDeckLine(message, item?)`, `isQuiet(message)` | the three copies of the label rule (`items.mjs:793`, `inbox-alert.js:59-123`, `wait.mjs:131`), and the wake choice | in-process |
| Deck line writer (`deck/store-stage.mjs`) | `deckLine(deck, event, text, at)`, `noteDeck(id, event, text)` | the two literal writers (`landOn`, `takeDefault`) and the shape a message is stored in | local-substitutable (the store) |
| Thread state (`deck/items.mjs`) | `threadState(item, now?)` | unchanged signature; reads the rule | in-process |
| Hook notice (`hooks/inbox-alert.js`) | `notice(replies, items)` | unchanged signature; reads the rule | in-process |
| Wait line (`deck/wait.mjs`) | `printed(reply)` | unchanged signature; reads the rule | in-process |
| Unanswered (`hooks/lib/deck.js`) | `awaitsPilot(item, baseline)`, `unanswered(items, posted, baseline, repo)` | `lastMessage` reads past quiet notes | in-process |
| Deck pause (`deck/deck-pause.mjs`, new) | `pauseOf(deck)`, `setPause(on, by)` | the one stored pause, read by `lanesOf` and the home | local-substitutable (the store) |
| Lane guard (`deck/lanes.mjs`) | `lanesFrom(items, repo, { …, paused })` | a paused deck refuses nothing; the Stop hook and the wait follow unchanged | in-process |
| Pause route (`deck/pause-route.mjs`, new) | `POST /pause` (page and Rune), `POST /api/pause` (bearer) | every way in, one write | remote but owned (HTTP) |
| Strip view (`deck/view/strip.mjs`) | `stripView(reads, query)` | the pause as Rune draws it, beside `alerts` | in-process |

Deletion test: removing the rule brings back three copies that already disagree (the analyst's fixture: a question's
default reads `paused` in `threadState` and "landing ended short" in the hook). It earns its keep. `noteDeck` and
`deckLine` both survive: one writes a whole item, the other a line inside a caller's write.

**Unconfirmed**: Rune reads the state from `deck_read`/`/api` (`deck/read.mjs:101`), not a copy of its own. S1's behaviour 5 owns confirming it.

## 4. Ubiquitous language

- **Deck event**: what a deck message reports, by name (`pr-opened`, `landing-short`, `default-taken`, …). One per message.
- **Deck note**: the label for a deck message with no event (stored before this change).
- **Quiet message**: a deck message stored with no `seq`. It wakes nobody and holds no turn, and it is read at the next read.
- **Waking message**: a deck message with a `seq`. It is handed to the pilot once and holds the turn until answered.
- **Event rule**: `readDeckLine`, the one place a deck event becomes a state, a notice and a wait line.
- **Deck pause**: the user's stored "stop pushing the pilot to take work": no lane refusal and no next ticket named while it is set. Not a stash, which is one ticket's.

## 5. Locked decisions

- **L1** The event is stored on the message at write (`event: '<name>'`). Rejected: a read-side text classifier, a regex per writer that a new writer silently misses (the analyst's option b, 8.5/15).
- **L2** One CJS module `hooks/lib/deck-events.js` holds the event table and the rule, required by the hook and imported by `deck/*.mjs` (the `blocked.js` precedent). Rejected: an ESM module the hook cannot `require`; two copies kept in step by a parity test.
- **L3** No store migration. An untagged line is read by what it already carries: `default: true` is a default taken, `REPORT_DUE` text is a report due, a line on a question is a pause (`paused`, as today), a gate2 whose `landing.state` is `refused` is a short landing, else a deck note. Rejected: rewriting 1614 stored lines in `deck.json`.
- **L4** A quiet message uses the existing quiet shape, `{ from: 'pilot', author: 'deck', event }` with no `seq` (ADR 0111's landing lines). Rejected: `from: 'deck'` with no `seq`, a third shape every `from` check would have to learn.
- **L5** Reads that decide waiting (`threadState`, `lastMessage` in the hooks) read past quiet messages, so a quiet message never answers or hides a user's reply. Rejected: leave the last message as is, which makes a PR-opened note read as the pilot's answer to the user.
- **L6** The run's ADR records L1-L5 and amends ADR 0111's quiet line to cover every quiet event.
- **L8** itm_8b6996712b1b is merged into this run (the user's "Merge these", itm_668a0b813ba1): it shares `deck/wait.mjs` and the Stop hook's lane read.
- **L9** The pause lives where the lanes are read: `lanesOf` passes it to `lanesFrom`, which then returns `refusal: null` and names no next ticket (the second half assumed, F1; see A10). The Stop hook and `pilot wait` read the daemon's lanes and need no change of their own. Rejected: a pause check in `hooks/stop-gate.js` and in `deck/wait.mjs`, two more copies of one rule.
- **L7** Grilling level: No grilling (itm_7956e9f415fa, pressed by the user). No design question is posted; every A‹n› below stands assumed and is listed for Gate 1.

## 6. Assumed decisions

- **A1** `Level: functionality`. The quiet set is the ticket's: feature PR opened, replanned, worktrees after a stage (its failures too), drift with the plan kept (first grant and after a landing), drift after this landing, landing progress. Tradeoff: a failed worktree prune or a drift is seen only at the pilot's next read. Rejected: waking on a prune failure, which is the case today and has never needed an action in the 97 stored lines.
  Verdict: overturned: "Drift after this landing" is an action for the pilot (pilot.md's Drift rule: merge the pilot branch into each open ticket's feat branch, then replan), so it still wakes once; the rest of the quiet set stands
- **A2** `Level: functionality`. The rail reads past a quiet message to the state before it (L5). The quiet message itself shows in the thread with its event label: in the byline on the web deck, as the message's bold first line in Rune, which needs no new Rune; none on a message stored before events. Tradeoff: a ticket's rail does not say "PR opened". Rejected: a state per quiet event on the rail.
  Verdict: stands
- **A3** `Level: technical`. Waking events keep their stored shape (`from: 'deck'`, `seq`), plus `event`. Tradeoff: none seen.
  Verdict: stands
- **A4** `Level: technical`. The writer scan is a source read of `deck/*.mjs` for calls of `deckLine(`, `noteDeck(` and `note(`, each with an `EVENT.` argument. Tradeoff: an aliased writer escapes it; `deckLine`'s runtime refusal catches that one. Rejected: a registry of call sites written by hand.
  Verdict: stands
- **A5** `Level: technical`. Each event's labels are short phrases from the writer's own text (for example `pr-opened` → state `PR opened`, wait `DECK PR opened`). Tradeoff: the wording is the implementer's within the table's test.
  Verdict: stands
- **A6** `Level: functionality`. `pilot wait` prints `DECK <label>: <next step>` for a deck message (before: `REPLY`). Tradeoff: one new word the pilot reads; the line is self-explaining, so `agents/pilot.md` is not edited. Rejected: keeping `REPLY` with a suffix, which still reads as the user.
  Verdict: stands
- red team: `deck/test/paused-standing.test.mjs:54` pins an untagged gate2 line with no landing state as `landing ended short`, and `:53` an untagged question line as `paused`; S1 would break both, and no slice owned the file. Changed: L3 keeps `paused` for an untagged question line, and S1 owns that test, its `:54` fixture given `landing.state: 'refused'`.
- red team: attacked whether `deck/items.mjs` importing `hooks/lib/` reaches the browser: it does not (`deck/ui/js/` imports no `items.mjs`; only server modules do). Attacked S1/S4 on `store-stage.mjs` and `items.mjs`: serialised by `after`. Attacked the drift dedupe (`deck/landing.mjs:434`), which keys on `author === 'deck'`: the quiet shape keeps that author. None further found.
- red team: walked S7's first behaviour against `deck/wait.mjs:199-207`: `recordFor` keeps only `refusal`, `blocked`, `runnable` and `letGo`, so the `(deck paused)` clear line needs S5's `lanes.paused` read through it. Changed: S7 comes after S5 as well as S3, and owns that one field.
- red team: S6's sentence in `agents/pilot.md` can push the pilot past its prompt-size pin (`scripts/test/measure-prompt.test.mjs:110`). Changed: S6's Prohibited bars a pin raise; it cuts as many words as it adds.
- red team: `deck/ui/render-pages.mjs` and `deck/server-routes.mjs` are also edited on feat/deck-media. S5's edits there stay to a pass-through and two table lines, so the second to land rebases on a small hunk.
- **A7** `Level: functionality`. QA runs on a scratch deck started from feat/deck-message-events; the live deck is never restarted (an analyst is measuring it). Tradeoff: the live mislabels stop only after landing and `pilot update`.
  Verdict: stands
- **A8** `Level: functionality`. The pause is deck-wide, every repository at once, as the user said "pause the deck". Tradeoff: one repository cannot run while another rests. Rejected: a pause per repository, a control per lane block.
  Verdict: stands
- **A9** `Level: functionality`. The route closest to the user's words: a Pause/Resume control on the deck home beside Weekly alerts, and on the user's chat word the pilot runs `pilot deck --pause on|off`, one sentence in `agents/pilot.md`. Both write the same stored pause. Tradeoff: the pilot's sentence costs prompt tokens under its pin. The other route, a `deck_ticket` action, would have shown the user the same home but given the pilot a tool in `deck/server-tools.mjs` (797 of 800 lines) instead of a command.
  Verdict: stands
- **A10** `Level: functionality`. The pause silences lane refusals and names no next ticket: the lane lines a new session and `pilot wait` print, and a `deck_ticket` answer, read `empty` where they named one, and a new session is handed no yellow ticket to start. Work in hand still shows: a held ticket, a pending switch, a successor owed. The deck's timers (idle, stash, yield) keep running. Tradeoff: a held yellow ticket's timers still post while paused. Rejected: refusals only, since `agents/pilot.md` acts on a lane line's `next`; silencing every deck timer, which is wider than the ticket's line.
  Verdict: taken on the default (itm_c61a04d9db78), no answer from the user; widened at QA from "lane refusals only" (F1)
- **A11** `Level: functionality`. The home shows the pause on the web deck. Rune shows it only if it renders the home's right strip (unconfirmed; S5's look owns checking). Tradeoff: Rune may need its own ticket.
  Verdict: overturned: the user works in Rune and has asked for web deck and Rune both on every deck change this week (Media, Status line truth, Tickets tab); Rune shows the pause in this run, not a later ticket
- **A12** `Level: technical`. The pause is stored in `deck.json` as `pause: { at, by }` and survives a restart. Rejected: a file of its own like `alerts.json`, which only a hook reading without HTTP needs.
  Verdict: stands
- **A13** `Level: technical`. The clear line is `lanes clear (was: <refusal>)`, or `lanes clear (deck paused)` when the pause cleared it.
  Verdict: stands
- **A14** `Level: functionality`. A landing's progress line still answers a Sign off or a short landing before it, but never a typed reply. This narrows L5. Tradeoff: after a typed reply, then a short landing, then the retry's progress line, the reply reads as answered, as it did before this run. Rejected: reading past the progress line like the other quiet events, which holds the pilot's turn on the Sign off for the whole landing.
  Verdict: taken on the default (itm_2c93859676c8), no answer from the user
- **A15** `Level: functionality`. A paused deck takes no ticket by itself: a Sign off press fills no lane and writes no `lane freed` line, and a clean finish posts no next-run hand-off. Tradeoff: after Resume nothing re-runs the take, so the pilot takes the next ticket from the lane line, which names it again; a waiting `pilot wait` that read the pause ends within one poll of Resume when that line has work; a pause pressed and lifted between two of its reads (up to 2 minutes) only prints the line. Rejected: the deck starting new work while the user has said to pause.
  Verdict: taken on the default (itm_beea6ff5286d), no answer from the user; found at QA (F9)

## 7. Out of scope

- The R3 widening: one module for every agent-facing state line (the analyst's later option).
- The rail's colour buckets (`STATE_BUCKETS`, `deck/ui/render-cards.mjs:316`): every event state colours as `waiting`, as `landing ended short` does today.
- Rewriting stored lines; the web thread page's byline for deck messages (ADR 0039).

## 8. Slices

Width 5; longest stem 3. Re-cut after the verdicts: A1 moves "Drift after this landing" to the waking set (S1's table, S4's pins); A11 adds S8.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 Every deck message carries its event, and the rail reads it | 1, 3 | `hooks/lib/deck-events.js` (new), `deck/store-stage.mjs`, `deck/store-items.mjs`, `deck/store-defaults.mjs`, `deck/store-tickets.mjs`, `deck/stash.mjs`, `deck/closing-report.mjs`, `deck/lander.mjs`, `deck/landing.mjs`, `deck/pr-writes.mjs`, `deck/run-prune.mjs`, `deck/server-tools.mjs`, `deck/stalled-waits.mjs`, `deck/items.mjs`, `deck/test/deck-events.test.mjs` (new), `deck/test/landing-display.test.mjs`, `deck/test/nothing-hidden.test.mjs`, `deck/test/paused-standing.test.mjs`, `docs/adr/0295-deck-message-events.md` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 The hook notice names the event | 2 | `hooks/inbox-alert.js`, `hooks/test/inbox-alert.test.js` | S1 (`readDeckLine`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 `pilot wait` prints a deck message as the deck's | 6 | `deck/wait.mjs`, `deck/test/idle-wake.test.mjs`, `deck/test/landing-wake.test.mjs`, `deck/test/wait-deck-line.test.mjs` (new) | S1 (`readDeckLine`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 Messages that ask for nothing are quiet | 4, 5 | `deck/store-stage.mjs`, `deck/items.mjs`, `hooks/lib/deck.js`, `deck/test/quiet-events.test.mjs` (new), `docs/design/deck-message-events/recount.mjs` (new) | S1 (`deck/store-stage.mjs`, `deck/items.mjs`, `isQuiet`) | `pilot:typescript-reviewer` | [S4](slices/S4.md) |
| S5 The user pauses the deck from the home | 7 | `deck/deck-pause.mjs` (new), `deck/pause-route.mjs` (new), `deck/server-routes.mjs`, `deck/lanes.mjs`, `deck/ui/render-strip.mjs`, `deck/ui/render-pages.mjs`, `deck/test/deck-pause.test.mjs` (new) | – | `pilot:typescript-reviewer` | [S5](slices/S5.md) |
| S6 The pilot sets the pause on the user's word | 7 | `bin/pilot.mjs`, `agents/pilot.md`, `deck/test/pause-cli.test.mjs` (new) | S5 (`POST /api/pause`) | `pilot:typescript-reviewer` | [S6](slices/S6.md) |
| S7 `pilot wait` says a lane block cleared | 8 | `deck/wait.mjs`, `deck/test/wait-lanes-clear.test.mjs` (new) | S3 (`deck/wait.mjs`), S5 (`lanesFrom`'s `paused`) | `pilot:typescript-reviewer` | [S7](slices/S7.md) |
| S8 Rune shows and toggles the pause | 7 | `deck/view/reads.mjs`, `deck/view/strip.mjs`, `deck/rune/src/regions/strip.rs`, `deck/rune/src/act_deck.rs`, `deck/rune/tests/deck/strip.rs`, `deck/test/view-strip-pause.test.mjs` (new) | S5 (`pauseOf`, `POST /pause`) | `pilot:rust-reviewer` | [S8](slices/S8.md) |

S1 is the walking skeleton: a writer stores a tagged line and the rail reads it through the rule. S2 and S3 change
one surface each. S4 flips the quiet events and teaches the waiting reads to step past them; it comes after S1, which
owns the same two files. S5 is the pause's own skeleton (store, route, lanes, home) and starts beside S1. S6 adds the
pilot's way in; S7 waits on S3 for `deck/wait.mjs` and on S5 for the lanes' `paused`. S8 draws the pause in Rune after S5. Ready at once: S1, S5; then S2, S3, S4, S6, S8 (width 5); stem S1 → S3 → S7.
Security is reviewed once on the feature's diff (`hooks/`, `agents/` and a new route).

## 9. Acceptance evidence

On a scratch deck from feat/deck-message-events (A7), in the order the user meets it:

1. A replanned ticket's rail reads its earlier state, not `landing ended short`, on the web deck and in `deck_read` (spec 1, 4).
2. A gate2 whose landing is refused reads `landing ended short`, and the hook says to answer on its gate2 (spec 1, 2).
3. A question left to its default: the hook says it closed on its default, and `pilot wait` prints `DEFAULT` (spec 2, 6).
4. An idle line: the hook names it and `pilot wait` prints `DECK idle` (spec 2, 6).
5. A feature PR opened: no `pilot wait` exit, no hook notice and no Stop hold; it is in `deck_read` (spec 4).
6. A user reply, then a PR-opened note on the same ticket: the Stop hook still holds on the reply (spec 5).
7. `node docs/design/deck-message-events/recount.mjs <store copy>` prints ≤ 98 `landing ended short` and 443 quiet (spec 4).
8. The user presses Pause on the home, in Rune and on the web deck: both read "Deck paused"; with a queued ticket the pilot's turn ends unblocked, and a user reply still reaches it (spec 7).
9. The user says "pause the deck" in chat: the pilot runs `pilot deck --pause on`, and the home shows it (spec 7).
10. After Resume and a take, `pilot wait` prints `lanes clear` once (spec 8).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 3 |
| S2 | planned | – | – | – | S1 | 2 |
| S3 | planned | – | – | – | S1 | 6 |
| S4 | planned | – | – | – | S1 | 4, 5 |
| S5 | planned | – | – | – | – | 7 |
| S6 | planned | – | – | – | S5 | 7 |
| S7 | planned | – | – | – | S3, S5 | 8 |
| S8 | planned | – | – | – | S5 | 7 |
| deck-message-events | planned | feat/deck-message-events | – | – | S1-S8 | 1-8 |
