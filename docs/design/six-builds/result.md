# Why Rune's thread page came out with parts missing

**Short answer:** most of what was missing had been ordered left out. Of the 46 rows we counted, 38 were left out on
instruction, 3 were not really missing, and 5 are missing with no reason found. Whether Rust played a part was not
tested.

## No test build ran

The plan was to have agents build the page again six times and compare the results. The question asking whether to run
them closed on its timer with "Run none". That is an assumption, not the user's answer, so the user can still ask for
the builds.

## What was counted

Commit `ea09d22e` is the build that first drew the thread page in Rune, on 20 November 2026. A script drew 12 made-up
threads with that commit's web page and listed each piece of text or link that the data sent to Rune did not hold. The
reply box was left out of the count. An earlier count gave 44; we did not look into the difference.

| Rows | What they are | Why they were counted |
| --- | --- | --- |
| 38 | The detail block: a sign-off's artefact, SHA and branch, a walkthrough's address and steps, the thread a lesson teaches | Ordered left out |
| 3 | "closed", twice, and "Teaching itm_000000000002" | Not missing |
| 5 | Two sentences, cut into pieces by the script | Missing, no reason found |

**The 38.** The build's step file was changed at 08:27 that day, in `8b5c864a`, to say: "`detail?` is left out (no
kind's detail as data yet)". The version signed the day before, `bfdbe1f0`, listed `detail?` and did not say to leave it
out. The build is dated 09:07.

**The 3.** Rune writes the word "closed" itself, in `deck/rune/src/regions/thread.rs`. In "Teaching itm_000000000002"
the data holds the thread's title in place of its id, which `titled()` in `deck/view/thread.mjs` does on purpose.

**The 5.** The web page says these two things, and neither the data nor Rune's own code did:

- "Picked up … by the pilot; nothing failed.", from `deck/ui/render-parts.mjs`
- "Typing /clear in this repository's terminal starts this run.", from `deck/ui/render-cards.mjs`

## What this cannot show

- **Whether Rust was a cause.** Nothing here compares a build with Rust to one without, so it neither blames nor clears
  Rust.
- **Whether the agent would have kept the 38 parts** had it not been told to leave them out.
- **Anything about other pages.** Only the thread page was counted, in one build.
- **How many features were lost.** A row is a piece of text or a link, not a feature, and one sentence can be three rows.
- **What Rune put on the screen.** The script reads the data sent to Rune. Only the rows above were looked up in Rune's
  code.
