# status-line-tabs: one status line with percentages and time left, and tabs named after their repository

## Overview

- **What changes**: The usage line reads `ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h` in the command line, the web deck and the Rune window. Tabs show the repository's name, and the `D3`-style deck numbers are gone. Long tables in Rune replies wrap instead of being cut off.
- **Why**: The three places showed different words and different figures, a deck number meant nothing to the person reading it, and a tab's name changed with the feature being built.
- **What you'll notice**: Coloured percentages on a grey line, a context figure that passes 100% once the hand-off mark is passed, plain repository names on tabs, and whole replies in Rune.
- **Can it be undone**: Yes, a two-way door: a revert restores the old line and names. No stored data changes. It affects everyone who reads the deck or the command line.

## 1. Problem

The user, on itm_8514c4dbaa75: "reformat the status line in both the rune ui and the cli to follow this one", with "the percentage for the ctx be based on our 2nd handoff token count", and "get rid of "D3" or any D<N> thing anymore", "the tab names should just be the name of the repo". Their picture shows grey words, bold coloured percentages and ` - ` between groups. Merged from itm_25b81bea0a68 on their "Merge these": in Rune, "the text cuts off on the right side".

## 2. Spec

Accepted by the pilot as the working spec. Lines 4 and 7 are the pilot's additions, agreed in outline with the ticket.

1. The line reads `ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h` in the command line, the web deck and Rune: same words, same order. `ctx` is always the session's own; `ses` and `wk` are the account's, from the shared file. Evidence: a test that 1 reading gives 3 equal texts; a test of 2 sessions, each showing its own ctx and the same ses and wk; a look at the 3 beside the picture.
2. Only the 3 percentages carry colour, in bold; every other character is one grey. Evidence: a look at the 3 clients, light and dark in the 2 that have both.
3. The context percentage is tokens over the hand-off mark, rounded down, and passes 100%. Evidence: a test that 245k reads 94%, 260k reads 100% and 300k reads 115%; the mark is written in 1 place.
4. A figure that is missing, over 12 hours old or past its reset reads `unknown`, never 0%. Before a session's first reading its ctx reads `ctx unknown`. An open, idle session keeps its figure. Evidence: a test per case, 0 of them showing a percentage.
5. No deck number shows on any page, in Rune, in the command line or in what `deck_status` answers. Evidence: a test that finds 0 `D<n>` in every page and region of a deck with 2 numbered folders; a look at home, a thread and Tickets in both clients.
6. A tab's name is its repository's name, never the feature, and a session in a worktree shows the repository's name too. Evidence: a test that a run sending `feature` leaves the name; 1 look per client while a run is live.
7. Two open tabs that would read the same are told apart: `work/app` and `home/app` for 2 repositories, `pilot` and `pilot (design-x)` for 2 trees of one. A name that is alone gets 0 extra characters. Evidence: a test per case.
8. The rules no longer tell agents to write deck numbers; `S2`, `L3` and `A1` stay. Evidence: reading `agents/pilot.md`, `GLOSSARY.md` and the new ADR finds 0 instructions to write one.
9. A reply in a Rune thread stays inside the pane at 800, 1000, 1280 and 1600 wide: long table cells and long unbroken paths wrap, in agent replies, the user's, and the one still "sending". The first message, the resolution, short tables and code blocks draw as before. Evidence: the headless whole-window test, with up to 1280.7 px hidden before and 0 after; the 8-column table at 800 wide keeps its accepted 55.1 px.
10. The figures are the true ones. practitioner: a monitoring engineer, who starts from the real usage file and checks against a second instrument. Evidence: at QA, ses and wk are within 1 point of Claude Code's own `/usage`, and the time left within 1 minute.

## 3. Findings

Read at cf8ba780, the base's tip when the cut was made.

| Fact | Where |
| --- | --- |
| The mark is a constant, `HARD_TOKENS = 260000`, not a setting. Changing it moves the hand-off, the colours and the new percentage together. A known window under 256,000 scales it: 166,400 at 200,000 | `hooks/context-size-guard.js:76`, `marksFor` |
| The command line draws its own payload; the deck draws the merged file, so ses and wk can differ today | `hooks/context-usage-statusline.js` `buildLine`, `mergeLimit` |
| The percentage bands are written 3 times | the hook's `colorFor`, `deck/ui/js/usage.mjs` `BANDS`, `deck/rune/src/regions/usage.rs` `band` |
| An entry over 12 hours old, or a limit past its reset, is already no reading | `hooks/lib/usage-state.js` `entryFor`, `liveLimit` |
| An open session stays fresh: the installer sets a 30 s refresh, and the 3 live entries were 1, 8 and 17 s old | `scripts/install-settings.mjs:70`; probe: `node -e` printing each entry's age in `~/.claude/context-usage-state.json`, read only |
| The web deck hides ctx on a tab with no reading; line 4 reverses that | `deck/ui/js/usage.mjs` `fill` |
| Every deck number is drawn through `tabCode` or `tabLabel`, except 2 written by hand and `deck_status`'s answer | `deck/ui/render-strip.mjs:206,215,339`, `deck/view/strip.mjs:27`, `deck/server-tools.mjs:562` |
| The number map is also the list of folders Create offers on the overview | `renderCreate`, `deck/view/strip.mjs` |
| `repoOf(dir)` already finds a worktree's repository | `deck/runs.mjs:131` |
| Rune draws a tab's name after its code only when they differ, so the new name would be drawn uncut | `deck/rune/src/regions/tabs.rs:170` |
| The hand-off stamp is read off the end of `deck_status`'s answer, not its start | `deck/client.mjs:531` `CHAINED` |
| The reply column has no zero minimum width | `deck/rune/src/regions/thread.rs:751` and `:791`; cause confirmed on itm_25b81bea0a68 |
| Four deck files sit at 799 of 800 lines: `runs`, `server-tools`, `server-routes`, `store-runs` | `wc -l`; the bar is `deck/test/facades.test.mjs` |

**Unconfirmed**: that Claude Code's refresh tick carries `current_usage` on an idle session after a long pause. S1 behaviour 8 owns it.

**Seams** (deepening pass):

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Usage line | `usageLine(reading, nowMs)`, `lineText(segments)` in `hooks/lib/usage-line.js` (new) | the words, the percentage of the mark, both sets of bands, the time-left format, `unknown`; replaces 3 copies of the bands | in-process |
| Usage reading | `readUsage(deck)` in `deck/usage.mjs` | which session's entry a tab reads, the file | local-substitutable (`PILOT_USAGE_FILE`) |
| Tab names | `tabNames(dirs)` in `deck/tab-names.mjs` (new) | the repository behind a worktree, clashes, how far to climb | local-substitutable (temp folders) |
| Reply column | `app::view` in Rune, drawn headless | the two reply rows' widths | in-process |

Deletion test: `tabCode` and `tabLabel` become pass-throughs once names carry everything, so S4 deletes them.

## 4. Ubiquitous language

- **Mark**: the token count at which a session hands off, `marksFor(window).hard`; 260,000 for a large window.
- **Segment**: one of the line's three groups, `ctx`, `ses` or `wk`.
- **Detail**: the grey words after a segment's percentage: a token count or a time left.
- **Until**: the moment after which a segment is no longer true and reads `unknown`.
- **Tab name**: what a tab reads: the repository's name, plus only what a clash needs.

## 5. Locked decisions

- **L1** Grilling level Functionality (the user, itm_2fa39f599e0b).
- **L2** QA runs on a separate test deck with made-up data, web and Rune, with no window on the user's desktop; the command line on made-up numbers (the user, itm_aff9c6932e45).
- **L3** itm_25b81bea0a68 is a slice here (the user, itm_33a942eb2e4f).
- **L4** Long cells and paths wrap (the user's Yes on itm_7d07c01d471a). Rejected there: sideways scrolling.
- **L5** ctx is a percentage of the mark, replacing ADR 0264's "never a percentage". Its reason was a window nobody could see; the mark is the point where the hand-off happens. Rejected: a percentage of the model's window.
- **L6** One builder makes the segments, and every client only draws them. Rejected: the same rules again in JavaScript and Rust, which is how three sets of bands arose.
- **L7** ctx keeps the guard's bands (yellow from 225,000, red from the mark); ses and wk keep 80, 90 and 95. The picture's orange at 245k is the guard's yellow band.
- **L8** Deck numbers are shown nowhere, replacing the deck half of ADR 0022 and the display half of ADR 0023.

## 6. Assumed decisions

- **A1** The command line shows only the three segments; the model and folder at its front go. Tradeoff: with several terminals open, the line no longer says which folder or model. Rejected: keeping them in grey. Open as itm_cc45b71e8fc3.
  Level: functionality
  Verdict: stands — assumed: only the three figures, itm_cc45b71e8fc3 open
- **A2** A tab reads its repository's name, with more only on a clash: parent folders for two repositories, the worktree's folder in brackets for two trees, without a leading `<repo>-`. The main folder keeps the plain name. Tradeoff: a name lengthens when a second tab opens. Rejected: always the folder's name. Open as itm_af0688fdd308.
  Level: functionality
  Verdict: stands — assumed: the repository's name, more only on a clash, itm_af0688fdd308 open
- **A3** The percentage uses the scaled mark on a small window, since that is where its hand-off happens. Rejected: a flat 260,000, which such a session never reaches.
  Level: technical
  Verdict: stands
- **A4** ctx rounds down, so 100% never shows before the mark. ses and wk round to nearest, as today.
  Level: technical
  Verdict: stands
- **A5** Time left shows two units, cut down: `2d 19h`, `4h 13m`, then `13m`, then `<1m`. A limit with no reset time shows its percentage alone.
  Level: technical
  Verdict: stands
- **A6** The overview, which belongs to no session, shows `ses` and `wk` only.
  Level: technical
  Verdict: stands
- **A7** While the deck does not answer, a client keeps its last line, and a segment turns `unknown` once its until has passed. Tradeoff: the time left stands still until the deck is back.
  Level: technical
  Verdict: stands
- **A8** The store keeps minting numbers and nothing shows them, because the map is Create's folder list. Rejected: removing the field, a store change for no visible gain.
  Level: technical
  Verdict: stands
- **A9** A folder that is no repository, or is gone from the disk, is named by its folder.
  Level: technical
  Verdict: stands
- **A10** `feature` still names the run in its record, status heading, report and pull request; only the tab ignores it.
  Level: technical
  Verdict: stands

red team: a first cut gave S4 no blocker. Its tab tests live in `deck/rune/tests/deck/header.rs`, which S3 owns, so S4 comes after S3.
red team: naming tabs one by one would leave Create's list with one `pilot` per old worktree. `tabNames` takes a whole list, and Create names its own.
red team: dropping `code` from the view would break an older Rune window, which requires it. S4 keeps the field, holding the name.

## 7. Out of scope

- The subagent rows' own percentages, and the guard's notices.
- Making the mark a setting.
- Copying the web deck's layout into Rune (itm_a3d857cbdd07). The usage line stays one element, so it can move.
- Old design documents and ADRs that say `D4`; `S`, `L` and `A` numbers.
- An 8-column table at 800 wide in Rune, a limit the user already accepted.

## 8. Slices

Width 2; longest stem 4

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The command line prints the new line | 1, 2, 3, 4, 5, 10 | `hooks/lib/usage-line.js` (new), `hooks/context-usage-statusline.js`, `hooks/test/usage-line.test.js` (new), `hooks/test/context-usage.test.js`, `docs/adr/0299-status-line-tabs.md` (new), `docs/adr/0264-statusline-token-count.md` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | The web deck shows the same line | 1, 2, 4 | `deck/usage.mjs`, `deck/view/usage.mjs`, `deck/ui/js/usage.mjs`, `deck/ui/js/live.mjs`, `deck/ui/js/time.mjs`, `deck/ui/render-rail.mjs`, `deck/ui/deck.css`, their tests | S1 (`usageLine`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | Rune shows the same line | 1, 2, 4 | `deck/rune/src/regions/usage.rs`, `deck/rune/tests/deck/header.rs`, `deck/rune/tests/deck/layout.rs` | S2 (`usageView`) | `pilot:rust-reviewer` | [S3](slices/S3.md) |
| S4 | Tabs carry the repository's name and no deck number | 5, 6, 7, 8 | `deck/tab-names.mjs` (new), `deck/tabs.mjs`, `deck/ui/render-strip.mjs`, `deck/ui/render-pages.mjs`, `deck/view/{strip,tabs,queue,thread}.mjs`, `deck/server-tools.mjs`, `deck/server-routes.mjs`, `deck/store-runs.mjs`, `deck/tools.mjs`, `deck/runs.mjs`, `deck/ui/deck.css`, `deck/rune/src/regions/tabs.rs`, `deck/rune/tests/deck/header.rs`, `agents/pilot.md`, `GLOSSARY.md`, ADRs, tests | S3 (`header.rs`) | `pilot:typescript-reviewer`, `pilot:rust-reviewer` | [S4](slices/S4.md) |
| S5 | Replies fit the window in Rune | 9 | `deck/rune/src/regions/thread.rs`, `deck/rune/tests/deck/thread_breaks.rs` | – | `pilot:rust-reviewer` | [S5](slices/S5.md) |
| S6 | Long words outside tables wrap in Rune (added at QA) | 9 | `deck/rune/src/thread_table.rs`, `deck/rune/src/theme.rs`, `deck/rune/tests/deck/thread_breaks.rs`, `deck/rune/tests/deck/thread_table.rs` | S5 (`thread_table.rs`) | `pilot:rust-reviewer` | [S6](slices/S6.md) |

S1 is the walking skeleton: a real payload goes through the shared builder and prints the finished line in a terminal.

Shared with other runs: itm_e14fa8db939d edits `deck/server-tools.mjs`, and itm_820462de450e edits `agents/pilot.md` and `deck/ui/deck.css`. S4 changes a few lines in each and merges the base first.

## 9. Acceptance evidence

On a separate test deck with made-up data, with no window on the user's desktop:

1. Feed the command line 245,000 tokens, 5% and 13%: it prints the ticket's line, grey but for three bold percentages (spec 1, 2, 3).
2. Feed it 300,000 tokens: `ctx 115%`, in red. Feed it nothing: three `unknown` (spec 3, 4).
3. Open the same readings on the web deck and in Rune, light and dark, beside the picture (spec 1, 2).
4. Open home, a thread and Tickets in both clients: tabs read repository names, with no `D` and a number (spec 5, 6).
5. Open two folders named `app`, then a repository and its worktree: each pair is told apart (spec 7).
6. Open a Rune thread with the long table at 1280 wide: its cells wrap, as on the web deck (spec 9).
7. Compare the real line with `/usage` in Claude Code (spec 10).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4, 5, 10 |
| S2 | planned | – | – | – | S1 | 1, 2, 4 |
| S3 | planned | – | – | – | S2 | 1, 2, 4 |
| S4 | planned | – | – | – | S3 | 5, 6, 7, 8 |
| S5 | planned | – | – | – | – | 9 |
| S6 (added) | planned | – | – | – | S5 | 9 |
| Status line and tab names | planned | feat/status-line-tabs | – | – | S1-S6 | 1-10 |
