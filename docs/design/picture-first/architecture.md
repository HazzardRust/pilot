# picture-first: screens are built from a picture the user approved, and shown beside it

## Overview

- **What changes**: Before a screen is built, you approve a picture of it. The builder works from that picture, and the check at the end shows the finished screen beside it.
- **Why**: Screens kept coming out badly. The screen to copy was only described in words, and those words never reached whoever built it.
- **What you'll notice**: Pictures on the plan you sign. At the end, one image per changed screen with both versions, and what still differs. The separate list of differences is gone. First comes a small trial, and the work stops if the picture does not win.
- **Can it be undone**: Mostly, a two-way door: a revert restores the old rules. Approved pictures stay in the project's history. It affects every later plan that changes a screen.

## 1. Problem

The user: "why the hell do the rune UIs always come out so garbage? i want good UI design to be a part of pilot". The analysis (itm_daaa7dc2c0b1) confirmed one cause. The screen to copy stays in the Gate 1 post as words. The plan, the slice file, the implementer and QA never get it, and no check asks for a picture or a comparison.

## 2. Spec

Accepted by the pilot as the working spec, 2026-12-23. Lines 3 to 8 are standing rules for every plan with a screen, in any project pilot runs in and on any stack, not for the deck's own screens. `practitioner:` marks a behaviour the brief did not ask for.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | Two builders of the same kind and model rebuild Rune's home cards, one with a picture of the web deck and one from words alone. If the picture does not win, nothing else is built and the user is asked. practitioner: an experiment designer hides which is which, and has someone who built neither do the count | The web deck and both builds on one question, marked A and B; the user's pick; a count of the 7 card properties | 1 pick; 7 properties counted per build; 0 later slices started before the pick |
| 2 | `pilot look snap` photographs a page running on this machine, the web deck included, signs in through a local file, and fails on a page that did not draw | Live on a scratch deck, light and dark; the unfilled page file refused; an outside address refused | At most 10 s a capture; exit 1 under 2% drawn; 0 outside addresses reached |
| 3 | In any project, a Gate 1 for a plan that changes or adds a screen names an attached picture for each one, whether or not the project has a `surface.json` | Tests: words only refused, a name with no attached file refused, a real picture stored | One picture per `Reference:` line, at most 4 files a post |
| 4 | The user sees those pictures in the Gate 1 itself | Live on a scratch deck, in the web deck and in Rune, looked at | 2 clients, 0 file paths to open by hand |
| 5 | Each slice file that changes a screen carries its picture and the signed font and colour lines | The slice check refuses a slice with a `look` behaviour and no existing picture | 3 lines per slice; exit 1 when one is missing |
| 6 | The implementer opens the picture before building, and its reviewer gets the picture beside the build | A run on the changed plugin, in a project that is not pilot: its transcript and its review | Picture opened before edit 1; 1 pair per changed screen in the review brief |
| 7 | One command joins the picture and the build in one labelled image, on any stack. practitioner: a designer compares at one size, so both are scaled to the same height | Run on the web fixture and on Rune, both images looked at | 2 to 4 PNGs in; at most 5 MB out |
| 8 | The review walkthrough, whoever posts it and however small the plan, shows a pair for each changed screen with what still differs beside it. The separate difference list is gone | Tests: a walkthrough without its pairs refused, one with them stored; live, a pair looked at on the deck | One pair and one `Differs:` line per signed screen; 0 difference questions |

Depth questions: the raw material is the running screen itself, captured, never a description. The outside check is the user's blind pick (line 1) and the drawn share read off the pixels (line 2).

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 1 | failure halfway | One trial build does not compile | The co-pilot's message to the pilot | That the trial has one build, and why | Rebuild that one from its unchanged brief | S1 | look |
| E2 | 2 | unsupported input | An address that is not this machine, or one holding a user name | stderr, exit 1 | The address, and that only this machine's own are taken | Give a 127.0.0.1, localhost or ::1 address | S2 | test |
| E3 | 2 | failure halfway | Nothing listens at the address, or the page answers 500 | stderr, exit 1 | The address and what it answered | Start the app, then run it again | S2 | test |
| E4 | 2, 7 | empty | The picture is under 2% drawn | stderr, exit 1, no PNG left | The share drawn, and that the page did not draw | Check the sign-in file and the address | S2 | test |
| E5 | 2 | interrupted mid-action | The browser is still running at its time limit | stderr, exit 1 | That the capture took too long | Run it again; the profile folder is gone | S2 | test |
| E6 | 2 | unsupported input | A PNG shape the drawn check cannot read | stderr, exit 0 | That the picture was not checked | Look at the picture | S2 | test |
| E7 | 3 | unsupported input | A `Reference:` line naming a file that is not attached, or not a picture | The refused post | The screen, and that no attached picture has that name | Attach it and post again | S4 | test |
| E8 | 3, 4 | at and past a limit | More than 4 changed screens | The refused post | "A post takes at most 4 files." | Join pictures with `pilot look pair` | S4 | test |
| E9 | 3 | repeated | Two `Reference:` lines for one screen | The Gate 1 | Both pictures; the screen is stored once | Nothing to do | S4 | test |
| E10 | 5 | empty | `Picture: none` with no reason | The slice check, exit 1 | `look-picture`, and that a reason is owed | Write the reason or name a picture | S5 | test |
| E11 | 6 | old data or an older version | A slice file from before this change, with no `Picture:` line | The implementer's report | That the slice carries no picture | Build as before | S6 | look |
| E12 | 7 | unsupported input | One image, five images, or a file that is not a PNG | stderr, exit 1 | Which one, and that 2 to 4 PNGs are taken | Give 2 to 4 PNGs | S3 | test |
| E13 | 8 | old data or an older version | A plan signed before this lands | The walkthrough | Nothing about pairs | Judge it from its steps | S7 | test |
| E14 | 8 | empty | A pair with nothing left to differ | The walkthrough | "nothing" beside that screen | Look at the pair and agree or not | S7 | test |

## 3. Findings

Read at f5cccbc2; the base is now 5d781867.

- **The words are only checked for presence.** `surfaceGate1Gaps` (`deck/gate2-evidence.mjs`) counts lines starting `Fonts:`, `Colour means:` and `Reference:`. No plan file carries any of them (the analysis: 0 plan files, 44 Gate 1s).
- **Files on a post already work.** deck-media's `withFiles` (`deck/media-attach.mjs`) copies `files` paths in for any `deck_post`. A path that does not exist refuses the whole post. `renderFiles(item.files)` (`deck/ui/render-pages.mjs`) and `filesOf(item)` (`deck/view/thread.mjs`) draw them for every kind. So line 4 needs no drawing code, by reading; not yet seen on a Gate 1. Limits: 4 files a post, 5 MB an image.
- **Files outlive the ticket only on its gate2.** `deck/media-sweep.mjs` deletes the rest at close, so the approved picture's lasting home is the repository.
- **The signed plan is stored on the ticket.** `planOf` (`deck/store-items.mjs`) keeps `surface`, not the screens. A closed gate1 leaves the live store after a day, so line 8 needs the screen names on the plan.
- **`snap` today** (`deck/look.mjs`) opens a file page with the network shut. It reports success whenever a PNG exists.
- **Prompt room**, from `node scripts/measure-prompt.mjs`: architect 42 tokens left, QA 33.25, at 5d781867. The implementer has no pin.
- **File room**: `deck/store-items.mjs` is at 796 of 800 lines, so S4 adds at most 4.

**Probes, 2026-12-23**, headless Chrome with a throwaway profile, a scratch deck from `pilot deck --scratch --seed-run docs/design/deck-media/run.json`, no window:

| Claim | Result |
| --- | --- |
| `--virtual-time-budget=5000` on the web deck | No picture after 60 s, 3 of 3: its event stream never ends |
| `--timeout=4000` instead | 1.2 to 1.4 s, 3 of 3 |
| The deck with no sign-in | Its refusal page, a picture, exit 0 |
| `deck-open.html` opened first in the same profile | Home photographed in light and dark |
| Proxy bypass `<-loopback>;127.0.0.1;localhost;[::1]` | example.com, 1.1.1.1, 169.254.1.1 blocked; its own address reached; a redirect to example.com gave no picture |
| Share of 16 px cells holding any pixel off the main colour | Not drawn: 0.20 to 0.68% (3 pages). Drawn: web 19.50 to 26.40% (6 captures), Rune 14.65 to 34.40% (8 captures) |
| Rune with no deck behind it | 6.96%, exit 0: the 2% line does not catch it |
| Two PNGs on a file page, photographed | One readable image. Rune's captures are 2560x1600, the web deck's 1280x800 |

**Unconfirmed**, each with its owner: `::1` reachable under the same flags (S2); pictures drawn well on a Gate 1 in both clients (S4); the 7 properties, which no file here holds: the pilot sends them to the co-pilot once both trial builds are pushed (S1).

**Seams**, from the deepening pass:

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Capture | `snap`, `pair` in `deck/look.mjs` | Address rule, sign-in, network limits, time limit, status and drawn checks, scaling | Local-substitutable: the browser start is injected |
| PNG reading | `pngSize`, `drawnShare` in `deck/png.mjs` | Chunks, inflate, row filters, size bounds | In-process |
| Look lines | `picturesOf`, `surfaceGate1Gaps`, `walkthroughPlanGaps` in `deck/gate2-evidence.mjs` | The grammar of `Reference:` and `Differs:`, matched against attached files | In-process |
| Slice check | `checkSlice` in `scripts/check-slices.mjs` | The three look lines, and whether the picture exists | In-process, `exists` injected |

Nothing shallow was found to fold.

## 4. Ubiquitous language

- **Reference picture**: the PNG the user approved at Gate 1 for one changed screen. _Avoid_: reference (alone), mock.
- **Mock-up**: a drawn proposal for a screen with nothing to copy; once approved, it becomes the reference picture.
- **Pair**: one image holding the reference picture and the build, labelled, at one height.
- **Drawn share**: the part of a capture's 16 px cells holding any pixel that is not its main colour.
- **Sign-in file**: a local page opened first, in the same throwaway profile, that signs the browser in.
- **Trial**: the first slice's two builds and the user's pick.

## 5. Locked decisions

- **L1** Grilling level: Functionality. The user, itm_aff910c3342a.
- **L2** QA runs on a separate test deck, in the web deck and in Rune built from the branch, with no window on the user's desktop. The user, itm_9775bfa71420.
- **L3** Merge none. The user, itm_a12ad2dfd713.
- **L4** Nothing after the trial starts before its result. The ticket. Rejected: building the tools beside the trial, which spends on an idea not yet shown to work.
- **L5** Pictures travel as deck-media's `files`; no second way. The ticket.
- **L6** Only this machine's own addresses can be photographed. The ticket, read by the security review.
- **L7** The co-pilot starts both trial builds. The pilot. Rejected: headless `claude -p` runs, unconfirmed for this use.
- **L8** Look rules stay body lines, not new `deck_post` fields. ADR 0210.
- **L9** For a screen with nothing to copy, the user gets one mock-up, approved or changed, before Gate 1. The user, itm_f9bfa77f7e5b. Rejected: two to pick from (A3).
  overridden: with one mock-up the user cannot compare looks without another round

The run's record is `docs/adr/NNNN-picture-first.md`.

## 6. Assumed decisions

- **A1** The user is not told which build had the picture until they have picked. About the same counts as not winning.
Tradeoff: a close result stops a run the picture may have helped a little, and one build each way leaves luck in. Rejected: showing which is which; three builds each way, at three times the cost.
Level: functionality. Question: itm_a5d5771fe48e; the user answered "Keep it hidden".
  Verdict: stands — the user chose it, itm_a5d5771fe48e

- **A2** The trial's cards do not ship with this ticket. The winning branch is kept for itm_a3d857cbdd07.
Tradeoff: the user waits longer for better cards. Rejected: landing them now, new cards inside the old layout.
Level: functionality. Question: itm_8565ee399c1e; the user answered "Wait for the next ticket".
  Verdict: stands — the user chose it, itm_8565ee399c1e

- **A3** For a screen with nothing to copy, the user picks from two mock-ups in one question, before Gate 1. Replaced by L9.
Tradeoff: one more question per new screen, and the plan waits on it. Rejected: one mock-up to approve; three.
Level: functionality. Question: itm_f9bfa77f7e5b; the user answered "Just one, to approve or change".
  Verdict: overturned: the user chose one mock-up to approve or change, itm_f9bfa77f7e5b

- **A4** Reference pictures are committed under `docs/design/<slug>/pictures/`, from made-up data, at most 1 MB each.
Tradeoff: every reader of the repository sees them, for good. Rejected: this machine only, where another computer has no picture.
Level: functionality. Question: itm_cd6bdd602f52; the user answered "Save them in the repository".
Their earlier words, "okay i want the change discussed to be systematically a part of pilot deck and how it operates in building UI.", widened lines 3, 6 and 8.
  Verdict: stands — the user chose it, itm_cd6bdd602f52

- **A5** A plan with nothing to picture writes `Reference: none, <why>` and its slices `Picture: none, <why>`.
Tradeoff: the deck checks that a reason is there, not that it is good. Rejected: always a picture.
Level: functionality. Question: itm_1522ae4800b1; the user answered "Yes, with a reason".
  Verdict: stands — the user chose it, itm_1522ae4800b1

- **A6** A capture under 2% drawn fails, on every stack.
Tradeoff: it catches an empty picture only. Rune with no deck behind it draws 7% and passes, so someone still looks. Rejected: a higher line, which would refuse sparse real screens; a line per stack, a setting to keep right.
Level: technical.
  Verdict: stands

- **A7** A running page signs in through `--sign-in <file>`.
Tradeoff: an app with a typed login is captured with another tool. Rejected: a key in the address, which reaches the process list and transcripts.
Level: technical.
  Verdict: stands

- **A8** The deck does not check that a Gate 1 names every changed screen. The slice check and the user do.
Tradeoff: a screen left out of both the slices and the post passes. Rejected: the deck reading slice files from git on each post, one more process on its main thread. At 5d781867 the deck can read a signed plan's text (`planAt`), so a picture column in §8 could close this later without a new reader.
Level: technical.
  Verdict: stands

- **A9** A plan signed before this lands has no stored screens and owes no pairs.
Tradeoff: runs in flight at the landing finish under neither rule. Rejected: keeping the difference list for them, two rules at once.
Level: technical.
  Verdict: stands

### Red team, by walking each slice's first behaviour against the files

- red team: the 7 properties in this plan or `brief.md` would hand the words-only builder the answers. They are written in neither; the co-pilot passes them to the counter only after both builds are pushed.
- red team: the words-only builder could open the web deck and look. Its brief forbids that page and any picture of it; the co-pilot checks its transcript before the user is asked.
- red team: a status check with no sign-in reads the deck's 401 and refuses a good capture. With `--sign-in` only the connection is checked, and the drawn share catches the refusal page.
- red team: a committed `surface.json` naming port 4321 would photograph the user's live deck. The web deck's names no address, so `--at` is required.
- red team: Rune's captures are twice the web deck's size, so an unscaled pair misleads. `pair` scales to one height.
- red team: the web deck prints its checkout path in a banner, which would be committed. S1 and S6 say to clear names and paths before a picture is kept.
- red team: `Differs:` lines count towards the walkthrough's 10-line limit, so five screens would be refused. S7 leaves them out of the count.
- red team: S4 and S7 would each half-build the stored screens. S4 writes `plan.screens`; S7 only reads it.

## 7. Out of scope

- Any change to Rune's or the web deck's own look: itm_a3d857cbdd07.
- Pixel comparison, or a score for how close a build is: the analysis rejected it.
- Typed logins, clicks or scrolling before a capture.
- Rune's exit code when it has no deck.
- A change too small to have a plan, which has no Gate 1 and so no picture to approve.

## 8. Slices

Width 3; longest stem 4 (S1, S2, S3, S6). 7 slices, within the ticket's 5 to 7.

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The trial: one screen from its picture, and from words | 1 | `docs/design/picture-first/trial/` | – | `pilot:rust-reviewer` | [S1](slices/S1.md) |
| S2 | Photograph a running page, refuse one that did not draw | 2 | `deck/look.mjs`, `deck/png.mjs`, `deck/ui/surface.json`, `bin/pilot.mjs`, `deck/README.md`, tests | S1 (trial result) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | Put the picture and the build in one image | 7 | `deck/look.mjs`, `bin/pilot.mjs`, tests | S2 (`deck/look.mjs`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 | A Gate 1 shows its pictures | 3, 4 | `deck/gate2-evidence.mjs`, `deck/store-items.mjs`, tests | S1 (trial result) | `pilot:typescript-reviewer` | [S4](slices/S4.md) |
| S5 | A slice that changes a screen carries its picture | 5 | `scripts/check-slices.mjs`, `skills/vertical-slicing/SKILL.md`, tests | S1 (trial result) | `pilot:typescript-reviewer` | [S5](slices/S5.md) |
| S6 | The crew takes, opens and passes on the picture | 3, 5, 6 | `agents/pilot-architect.md`, `agents/pilot-implementer.md`, `skills/ui-design/` | S3 (`pilot look pair`), S4 (`Reference:` line), S5 (`Picture:` line) | `pilot:typescript-reviewer` | [S6](slices/S6.md) |
| S7 | The review walkthrough shows the pairs | 8 | `deck/gate2-evidence.mjs`, `deck/store-items.mjs`, `deck/walkthrough-shape.mjs`, `agents/pilot-qa.md`, `skills/pilot-walkthrough/SKILL.md`, tests | S3 (`pilot look pair`), S4 (`deck/gate2-evidence.mjs`) | `pilot:typescript-reviewer` | [S7](slices/S7.md) |

S1 is the walking skeleton: a picture taken, a screen built from it, and both shown to the user, all by hand.

**If the picture loses**: S2 to S7 never start. The two trial builds are thrown away, their branches and worktrees with them. This plan and the trial's pictures and count stay. The user is asked what to do next.

**Overlap**: self-right S8 edits `deck/gate2-evidence.mjs` and S9 edits `skills/pilot-walkthrough/SKILL.md`; whoever lands second merges. deck-never-blocks edits `deck/README.md` only. New tests run in-process: 0 new process starts beyond the slice check's existing ones.

## 9. Acceptance evidence

On the scratch deck QA leaves running, in the web deck and in Rune from the branch, with no window on the user's desktop:

1. The trial's question: three pictures, a pick, and the count (line 1).
2. A Gate 1 with its picture showing in both clients (lines 3, 4).
3. A slice file with its picture, and the slice check refusing one without (line 5).
4. A small run on the changed plugin: the picture opened before the first edit, the pair in the review (line 6).
5. The pair of the web fixture and the pair of Rune (lines 2, 7).
6. A walkthrough with one pair per screen and what still differs (line 8).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1 |
| S2 | planned | – | – | – | S1 | 2 |
| S3 | planned | – | – | – | S2 | 7 |
| S4 | planned | – | – | – | S1 | 3, 4 |
| S5 | planned | – | – | – | S1 | 5 |
| S6 | planned | – | – | – | S3, S4, S5 | 3, 5, 6 |
| S7 | planned | – | – | – | S3, S4 | 8 |
| feature | planned | feat/picture-first | – | – | S1-S7 | 1-8 |
