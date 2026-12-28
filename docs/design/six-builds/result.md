# Why Rune's thread page came out with parts missing

**Short answer:** most of what was missing had been ordered left out, by the agent directing the build. Of the 46 rows we
counted, 38 were left out on that order, 3 were not really missing, and 5 are missing with no reason found. Whether Rust
played a part was not tested.

## No test build ran

The plan was to have agents build the page again six times and compare the results. The question asking whether to run
them closed on its timer with "Run none". That is an assumption, not the user's answer, so the user can still ask for
the builds.

## What was counted

Commit `ea09d22e` is the build that first drew the thread page in Rune, on 20 November 2026. A script drew 12 made-up
threads with that commit's web page and listed each piece of text or link that the data sent to Rune did not hold. The
reply box was left out of the count, because at that commit it was still an empty stub for a later step to fill. An
earlier count gave 44; we did not look into the difference.

| Rows | What they are | Why they were counted |
| --- | --- | --- |
| 38 | The detail block: a sign-off's artefact, SHA and branch, a walkthrough's address and steps, the thread a lesson teaches | Ordered left out |
| 3 | "closed", twice, and "Teaching itm_000000000002" | Not missing |
| 5 | Two sentences, cut into pieces by the script | Missing, no reason found |

**The 38.** At 08:27 that day the run's co-pilot, an agent, changed the build's step file in `8b5c864a` to say:
"`detail?` is left out (no kind's detail as data yet)". The version signed before that, `bfdbe1f0`, listed `detail?` and
did not say to leave it out. The build is dated 09:07.

**The 3.** Rune writes the word "closed" itself, in `deck/rune/src/regions/thread.rs`. In "Teaching itm_000000000002"
the data holds the thread's title in place of its id, which `titled()` in `deck/view/thread.mjs` does on purpose.

**The 5.** The web page says these two things, and neither the data nor Rune's own code did:

- "Picked up … by the pilot; nothing failed.", from `deck/ui/render-parts.mjs`
- "Typing /clear in this repository's terminal starts this run.", from `deck/ui/render-cards.mjs`

## One earlier sign

Before this count, an analysis had one Sonnet agent write only the JavaScript part from the signed step. It lacked 6 rows
where the real build lacked 44, and it kept the detail block and both sentences. That is one run, its prompt named a
web page file the step did not, and one bug in it was fixed before counting. This is from
that analysis's log; we did not run it again. It is a sign, not proof.

## What this cannot show

- **Whether Rust was a cause.** The one run above had no Rust, but it differed from the real build in other ways too, so
  this neither blames nor clears Rust.
- **Whether the order alone lost the 38.** The signed step may have lost some of them too in a build with Rust.
- **Anything about other pages.** Only the thread page was counted, in one build.
- **How many features were lost.** A row is a piece of text or a link, not a feature, and one sentence can be three rows.
- **Every loss.** The script skips very short pieces and times, and counts a piece as held if its text is anywhere in
  the thread's data.
- **What Rune put on the screen.** The script reads the data sent to Rune. Only the rows above were looked up in Rune's
  code.
