# Principles review of deck-message-events at a8166988

Principles review of deck-message-events at a8166988: 7 findings, 3 nits. F1 and F2 are behaviour defects, both reproduced. Diff coverage and mutation did NOT run.

## 1. The case against
| id | case it is not needed | with less | verdict | evidence | net |
|---|---|---|---|---|---|
| L1 | text already says the event | regex per writer | needed | spec 1, spec 3 | 0 |
| L2 | each surface could word its own | 3 copies again | needed | spec 1 "one rule" | 0 |
| L3 | old lines could all read `deck note` | old short landing mislabelled | needed | spec 1, E2, E3 | 0 |
| L4 | a `seq` with a skip flag | a third shape | needed | spec 4 (0 wakes, 0 holds) | 0 |
| L5 | leave the last message as is | a PR note hides a reply | needed, not applied everywhere (F2) | spec 5 | 0 |
| L6 | record | – | needed | no built line | 0 |
| L7 | record | – | needed | no built line | 0 |
| L8 | record | – | needed | no built line | 0 |
| L9 | nulling the refusal is one of several reads that push work | blank the picks too | simplify (F1) | deck/lanes.mjs:175 | +4 |
| A1 | drift could be quiet | – | needed | spec 4 names the 5 quiet events | 0 |
| A2 | quiet label "shows in the thread": it does not | no labels on quiet rows | simplify (F3) | hooks/lib/deck-events.js:44,47,52,53,58 | -1 |
| A3 | – | – | needed | spec 4 "exactly 1" for waking events | 0 |
| A4 | `deckLine` already throws | hand-written-line scan only | simplify (F6) | deck/test/deck-events.test.mjs:68-80 | -12 |
| A5 | one label could serve `state` and `says` | loses `paused`/`stashed` | needed | spec 2, spec 3 labels | 0 |
| A6 | keep `REPLY` | reads as the user | needed | spec 6 | 0 |
| A7 | record | – | needed | no built line | 0 |
| A8 | per-repo pause | more controls | needed | spec 7 "pause the deck" | 0 |
| A9 | page only | no chat route | needed | spec 7 "asks in chat" | 0 |
| A10 | silence timers too | – | needed | spec 7 names lane guards only | 0 |
| A11 | web only | Rune blind | needed | spec 7 "2 of 2 clients" | 0 |
| A12 | `by` is never read | `pause: { at }` | simplify (F4) | deck/deck-pause.mjs:9,13-14,22 | -5 |
| A13 | bare `lanes clear` | loses why | needed | spec 8, E19 | 0 |
| A14 | progress read past like the rest | holds the turn for a whole landing | needed | spec 5 for typed replies; the Sign off half is the default taken | 0 |
| S1 | – | – | needed | spec 1, 3 | 0 |
| S2 | – | – | needed | spec 2 | 0 |
| S3 | – | – | needed | spec 6 | 0 |
| S4 | – | – | needed | spec 4, 5 | 0 |
| S5 | – | – | needed | spec 7 | 0 |
| S6 | – | – | needed | spec 7 (chat) | 0 |
| S7 | – | – | needed | spec 8 | 0 |
| S8 | – | – | needed | spec 7 (Rune) | 0 |

| surface | whole surface it belongs to | look-for it fails | findings | net |
|---|---|---|---|---|
| deck-events.js exports | hooks/lib, required by hooks and deck/ | needless entry point; one decision in several modules | F2, F3, F5, F7 | +13 |
| `deckLine` / `noteDeck` | store write functions | – | F6, N1 | -13 |
| `threadState`, `unanswered` | thread reads (also `owed`) | API missing: "last message that waits" | F2 | under F2 |
| hook notice | PostToolUse context | – | 0 | 0 |
| `pilot wait` output | wait lines the pilot acts on | misleads while paused | F1 | under F1 |
| `lanesFrom` / `/api/record` lanes | wait, Stop hook, session start, `deck_ticket` answers | caller must know a rule it is not told | F1 | +4 |
| `pauseOf` / `setPause` | deck store | stored field with no reader | F4 | -5 |
| `POST /pause`, `/api/pause` | deck routes | – | 0 | 0 |
| `pilot deck --pause` | `pilot deck --<flag>` | – | 0 | 0 |
| strip: web, `stripView`, Rune | right strip | positional parameters | N3 | 0 |
| internal | – | – | N2 | -4 |

**Strongest argument**: the design fixed three reads and called that the rule. "What waits" and "is work being pushed" are each still decided in further places, and one of each is wrong today.
**Built instead**: one `waitingMessages(messages)` that every waiting read calls, and a pause that empties the lane picks inside `lanesFrom`, so all its callers inherit it.
**Could do without**: `by`, the quiet labels, exported `isQuiet`, and the call-shape half of the writer scan.

## 2. Verdict
7 findings, 3 nits. Taking every finding nets about 0 lines: -25 removed, +25 added (F1 4, F2 7, F7 14). The nits take off 5 more. All of it is well under 150.

## 3. Tools
| check | command | result | runtime |
|---|---|---|---|
| install | `npm ci --ignore-scripts` | exit 0 | 5.3 s |
| coverage, mutation | `pilot evidence --dir … --base origin/hazzardrust-pilot` | not run, lines below | not recorded |
| complexity | `npx eslint`, max 10 | exit 1, 47 whole functions over 10 in changed files; not compared with base. `isReadPast` and `readDeckLine` are not among them | not recorded |
| duplication | `npx jscpd` | 4 clones, 0.31%; locations not printed | not recorded |
| dead code | `npx knip` | exit 1, 1,323 lines with no knip config (964 "unused files"): unusable; I used grep for callers | not recorded |
| dependency shape | `npx madge --circular` | 7 cycles, none through deck-events.js, deck-pause.mjs or pause-route.mjs; not compared with base | 3.8 s |
| Rust (deck/rune) | – | not covered: the runner looks for `Cargo.toml` at the root only | – |

`Diff coverage: not run (no selection: selection is 70227 characters of argv, over 24000)`
`Diff mutation: not run (no coverage to choose mutants from)`
So there are no survivors to list, and test strength here rests on my reading alone. I did not run `pilot test`.

## 4. Findings
| # | surface | sev | principle | where | evidence | symptom | minimal fix | net |
|---|---|---|---|---|---|---|---|---|
| F1 | lanes | finding | modularity (spec 7) | deck/lanes.mjs:166-177 | Paused, `lanesFrom` with a queued red ticket still returns `"planning: empty → next itm_aaaaaaaaaaaa"` (run). `NO REPLY` and the session-start notice print those lines and never `paused`. agents/pilot.md:23 says "spawn the co-pilot the `co-pilot` lane names"; :67 says "act on the lanes and owed rows it prints". So a new session, or a 50-minute timeout, tells the pilot to start work on a paused deck. | unknown unknowns | While paused, `lanesFrom` drops the picks (no `lane.next`, `queued` false). The lines read `planning: empty` / `co-pilot: none`, which both existing line patterns accept. S5's behaviour 1 test changes with it. Not a removal: the pick must be suppressed somewhere, and here it is once. | +4 |
| F2 | thread reads | finding | modularity (L5) | deck/owed.mjs:61 | `isHeld` uses `threadState`, which now reads past the note; the line still uses `lastSaid`. Run: a gate2 with a delivered "Did the migration run?" then a progress line gives `the pilot has it` and `{"line":"landing started in C:/x-land","why":"held"}`. The next session gets the deck's text in place of the user's question. No row appeared before this run. | change amplification | Replace the exported filter callback `isReadPast` with `waitingMessages(messages)`, called by `threadState`, `lastMessage` and `owed`; add one `owed` test. It adds because the assertion is missing. | +7 |
| F3 | deck-events | finding | *subtraction* | hooks/lib/deck-events.js:44,47,52,53,58 | All 3 callers of `readDeckLine` ask only when `from === 'deck'`; quiet lines are `from: 'pilot'`. 15 strings are never shown. A2 says the label shows in the thread, but `renderMessage` and `byOf` print only "deck". | cognitive load | Make quiet rows `{ wakes: false }`. This narrows spec 3's "each of the 19". Showing the label instead is the additive option and would make A2 true. | -1 |
| F4 | pause store | finding | *subtraction* | deck/deck-pause.mjs:9,13-14,22 | `by` is stored and validated; no product code reads it (grep). `stripView` strips it out; only tests assert it. | cognitive load | Delete `SETTERS`, `by` and the two arguments. Moves A12's stored shape. | -5 |
| F5 | deck-events | finding | *subtraction*, *depth* | hooks/lib/deck-events.js:98; deck/test/deck-events.test.mjs:94-99 | `isQuiet` has no caller outside its module but its own test. quiet-events.test.mjs already proves the behaviour through `unanswered` and `threadState`. | cognitive load | Stop exporting it; delete that test. | -7 |
| F6 | `deckLine` | finding | *depth*: Implementation-coupled | deck/test/deck-events.test.mjs:68-80 | The scan needs a literal `EVENT.x` as the second argument on one line, and exactly 20 calls. It breaks S1's "Rewrite check: any store of the event … keeps 1-4". It would reject the natural `say(event, text)`; pr-writes.mjs:66,76,79 passes closures instead (my inference that the scan is why). | change amplification | Keep `UNNAMED` and the `deckLine` throws; drop the call matching and the count. Moves A4 and spec 3's scan, so it is the pilot's call. | -12 |
| F7 | deck-events | finding | readability (terms) | GLOSSARY.md | None of §4's six terms is there. "Quiet message" also meets line 393, `_Avoid_: Quiet (that is a crew kind's live window)`. | unknown unknowns | Add the lasting terms with their log rows, and say how the two senses of "quiet" differ. An addition because the entries are missing. | +14 |
| N1 | `deckLine` | nit | minimalism | deck/store-items.mjs:453-454 | Two branches differ only in the event | – | One call with the event chosen inline; needs F6 | -1 |
| N2 | internal | nit | *subtraction* | deck/items-bounds.mjs:44-49 | `REPORT_DUE` passes through two re-exports | – | closing-report.mjs re-exports it from deck-events.js; repoint 2 test imports | -4 |
| N3 | strip | nit | modularity | deck/ui/render-pages.mjs:273 | `renderHomePage` takes a 15th positional argument | – | Leave it; pass `reads` when that call is next reworked | 0 |

The `avoid` candidates from the glossary check (resume, message, API) are plain English: no misuse. For extensibility I found no named next change that the design makes costly.

## 5. Friction
- `pilot evidence` cannot measure a diff this wide: its test selection was 70,227 characters of argv against a 24,000 limit, so the two checks that matter most were lost.
- knip has no config here, so its 1,323 lines carry no signal.

## 6. Pushback on the brief
- The brief lists A14 as known but not that the read-past rule has another reader. I would have had S4 grep every `lastSaid` and `replies.at(-1)` call; F2 would have shown up there.
- L9's "the Stop hook and `pilot wait` need no change" holds for the refusal only. Acceptance step 8 checks only that the turn ends unblocked, so QA would pass it with F1 in place. Add a session start and a `NO REPLY` timeout while paused to the walkthrough.
- QA should get coverage and mutation from a narrower selection before Gate 2, or say plainly that they never ran.

My worktree is removed; nothing was changed.
