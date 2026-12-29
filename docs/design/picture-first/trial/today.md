# Rune's home cards match the web deck's

You build this one slice. This text is your whole brief and your slice file: there is no other to read.
Reviewers: `pilot:rust-reviewer`
Model: opus — matching a look in another toolkit is judgement.

Worktree: `<WORKTREE>` · Branch: `<BRANCH>` · Cut from: `<BASE>` · Remote: origin
Run `npm ci` in the worktree first.

Fonts: Inter for the words, JetBrains Mono for code, ids and times, as `deck/DESIGN.md` section 6 decides.
Colour means: what `deck/DESIGN.md` section 4 gives each token, in light and in dark.
Reference: the home cards, the web deck's home cards as `deck/ui/` draws them.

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
