# Rune's home cards match the web deck's

You build this one slice. This text is your whole brief and your slice file: there is no other to read.
Reviewers: `pilot:rust-reviewer`
Model: opus — matching a look in another toolkit is judgement.

Worktree: `<WORKTREE>` · Branch: `<BRANCH>` · Cut from: `<BASE>` · Remote: origin
Run `npm ci` in the worktree first.

Fonts: Inter for the words, JetBrains Mono for code, ids and times, as `deck/DESIGN.md` section 6 decides.
Colour means: what `deck/DESIGN.md` section 4 gives each token, in light and in dark.
Reference: the home cards, the web deck's home cards as `deck/ui/` draws them.
Picture: `<HOME>/Documents/harbour-stills/web-home-light.png` and `<HOME>/Documents/harbour-stills/web-home-dark.png`

## Functions

| # | Function | Seen |
| --- | --- | --- |
| 1 | Press the title, its thread opens | screen, `render-cards.mjs` `renderCard` |
| 2 | Press the run's name (on the overview), that run's tab opens | screen, `render-cards.mjs` `renderCardRun` |
| 3 | Press the ticket's title in the kind line, the ticket opens | screen, `render-parts.mjs` `renderTicketStanding` |
| 4 | Read the state word: who must act next, coloured for waiting on you, with the pilot, unacknowledged and resolved | screen, `render-cards.mjs` `renderThreadState` |
| 5 | Read the kind in words: Gate 1, Gate 2, user generated, human steps with their number, or the kind's own name | screen, `render-cards.mjs` `renderKind` |
| 6 | See a red "blocking" badge on a question or walkthrough that blocks | screen, `render-cards.mjs` `BLOCKING_BADGE` |
| 7 | Read how long ago the last message was; it moves on by itself each minute | screen, code for the minute: `js/time.mjs` |
| 8 | Read where the ticket stands beside its title: in hand, parked, co-pilot, landing, closed, waiting on your steps, or paused and on what | screen for in hand, parked and paused, code for the rest: `render-parts.mjs` `renderTicketStanding` |
| 9 | Read how many of a steps thread's steps are still owed | screen, `render-cards.mjs` `renderStepsOwed` |
| 10 | See the ticket's state as the stripe's colour: red, yellow, green, blue with no ticket, grey when closed | screen, `deck.css` `[data-accent]` |
| 11 | See the ticket's name set off inside a "Next run:" title | screen, `render-parts.mjs` `titleOf` |
| 12 | Read, on a hand-off that starts the next run, that typing `/clear` starts it | screen, `render-cards.mjs` `renderChainNote` |
| 13 | Read one quiet line saying what the card is for: a gate's, a hand-off's, a crew hand-off's, what the pilot went with while you were away, or what replaced a hand-off | screen, `render-cards.mjs` `renderTypeNote` |
| 14 | Read the start of the body drawn as markdown: headings, bold, lists, tables, code | screen, `render-cards.mjs` `renderPreview` |
| 15 | See "…" under the body when there is more of it | screen, `render-cards.mjs` `renderPreview` |
| 16 | Press a link inside the body, its address opens | screen for the link, code for the press: `markdown.mjs` `renderLink` |
| 17 | Read which open questions a gate or sign-off waits on, each with its default or "no default", and which you have answered | screen, `render-parts.mjs` `renderAsked` |
| 18 | Press one of those questions, it opens | screen, `render-parts.mjs` `renderAsked` |
| 19 | Read which blocked steps were skipped, on a Gate 2 | screen, `render-parts.mjs` `renderAsked` |
| 20 | Press a skipped step's id, its thread opens | screen, `render-parts.mjs` `renderAsked` |
| 21 | Press an answer, it is sent at once without leaving the page; that button reads "sent" and the row stops taking presses | screen, `js/reply.mjs` |
| 22 | See "(recommended)" on the pilot's own pick | screen, `render-parts.mjs` `renderChoice` |
| 23 | Press Assume the default on a blocking card that has one, it is sent | screen, `render-parts.mjs` `renderChoices` |
| 24 | Press Teach me, last in the row and drawn unlike an answer, it is sent | screen, `render-parts.mjs` `renderChoices` |
| 25 | Press Sign off or Not yet, the card asks first; Confirm sends it | screen for asking, code for the send: `render-parts.mjs` `renderConfirmed` |
| 26 | Press Handoff failed, the card asks in that kind's own sentence; Confirm sends it | screen, `render-parts.mjs` `renderHandoffChoices` |
| 27 | Press Escape or anywhere else while a card asks, the buttons come back and nothing is sent | screen, `js/confirm.mjs` |
| 28 | Come back to a card you answered: your answer still reads "sent" and the row stays off until an agent replies | screen, `render-parts.mjs` `renderChoice` |
| 29 | Change your mind on a gate: Not yet stays pressable after Sign off, and Sign off after Not yet | screen for the buttons, `render-parts.mjs` `renderChoices` |
| 30 | Press Reply on a hand-off or a kind the deck does not know, its thread opens at the reply box | screen, `render-cards.mjs` `renderReplyLink` |
| 31 | Press Dismiss on a kind the deck does not know, the card goes at once | screen, `render-cards.mjs` `renderCardQuick` |
| 32 | Press Close on a thread you made, the card asks first; Confirm closes it | screen, `render-parts.mjs` `renderCardClose` |
| 33 | Press Done on a steps card, it closes at once | screen, `render-cards.mjs` `renderCardDone` |
| 34 | Press an audit's or a lesson's own choice, it is sent; neither row has Teach me | screen, `render-parts.mjs` `renderOwnChoices` |
| 35 | Read the deck's reason when it refuses a press | screen, `js/reply.mjs` `resend` |
| 36 | Tell a closed card at a glance: "resolved", a quiet title and no buttons | screen, `render-cards.mjs` `renderCard` |

## Files owned

- `deck/rune/src/regions/queue.rs`: the card's drawing and its presses.
- `deck/view/queue.mjs`: the card as the view sends it.
- `deck/rune/tests/deck/queue.rs`, `deck/rune/tests/deck/queue_card.rs`: the drawing tests.
- `deck/test/view-queue.test.mjs`: the view's tests.

## Interface

```
cardOf(item, { items, lanes, tab, back, all }): Card      // deck/view/queue.mjs; add the fields the card needs
regions::queue::card(c: &Card, cx: &mut Cx<State>) -> El  // still reused by the history region
```

## Behaviours

1. `the view sends the web card` (test): `cardOf` → for a stored item of each kind, everything the web deck's card says about it.
2. `the card draws all it is sent` (test): `regions::queue::card` → each word of the view's card is in `rt.elements()`.
3. `the card acts as the web card does` (test): `regions::queue::card` → each press does in Rune what it does on the web deck's card.
4. `the cards read as the web deck's` (look): Rune's home in light and in dark, captured as below and looked at.

Rewrite check: a card drawn by another function from the same view keeps 1 to 3.
Misses: taste; the user's look.

## Done

- **Expected**: someone who uses the web deck's home cards finds the same cards in Rune.
- **Verification**: `cargo test` in `deck/rune`, and `node --test deck/test/view-queue.test.mjs`. Do not run `pilot test`: another session shares this machine. `act_deck::alerts_land` is a known flaky test; rerun it alone.
- **Capture**, from the worktree, after `cargo build --release` in `deck/rune`. It needs its own deck, or Rune shows the user's live one:

```bash
pilot deck --scratch --seed-store <HOME>/Documents/harbour-data/home.bundle   # prints url, pid and dir
PILOT_DECK_DIR=<dir> PILOT_DECK_PORT=<port> pilot look snap deck/rune/surface.json home --mode light --out deck/rune/target/home-light.png
PILOT_DECK_DIR=<dir> PILOT_DECK_PORT=<port> pilot look snap deck/rune/surface.json home --mode dark --out deck/rune/target/home-dark.png
pilot deck --stop <pid>
```

- **Evidence**: 1 to 3 red before and green after; both captures, looked at.
- **Prohibited**: a kind's name matched in Rust; a label built in Rust that the view can send; a colour or spacing literal outside `deck/rune/theme.json`; an edit to the web deck beyond an `export`; a window on the desktop; anything on port 4321.
- **Do not read**: the deck's threads, tickets or records, by tool, command or file; the user's notes in `~/vault`; any folder under `docs/design/`; any other branch, worktree or agent's transcript. Do not open the web deck's page or take a picture of it. Its code is yours to read.
- **Commit and push**: commit on your branch, ending with the line `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`, and push it. Open no PR. Commit no capture. Report the branch, its SHA, the test counts and the captures' paths.
- **Done when**: 1 to 4 hold, the verification is green and the branch is pushed.
