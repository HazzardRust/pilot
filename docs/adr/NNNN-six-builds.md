---
status: proposed
date: 2026-12-27
tags: [rune, trials, evidence]
supersedes: []
superseded_by: []
paths: [docs/design/six-builds/trial/]
---
# The six-build test is read by a rule fixed before the first build

We decided how the test of why Rune's thread page lost its parts is read before any build of it starts, so the answer
cannot be fitted to the scores. The real build had two suspects at once: its step was changed before it was built, and
half of it was Rust. Three builds take the changed step with the JavaScript part only, and three the signed step with
the Rust part too.

Each build is scored on the 44 parts the real build lacked. It has lost them at 22 or more absent and kept them at 11 or
fewer. With Rust, a part sent but not drawn is absent too. A side is lost or kept only when all its builds are.

| Changed step, JavaScript only | Signed step, with Rust | Answer |
| --- | --- | --- |
| lost | kept | the changed step |
| kept | lost | the Rust half as well |
| lost | lost | cannot tell yet; offer 2 more builds, signed step, JavaScript only: both kept means either is enough alone, else cannot tell |
| kept | kept | cannot tell yet; offer 2 more builds, changed step, with Rust: both lost means only the two together, else cannot tell |
| a side whose builds disagree, or any build in between | | cannot tell, and no more builds are offered |

The 2 more builds run only on the user's own Yes, asked with the six scores and the cost; silence is no.

We rejected reading six builds alone, because two alike sides fit several causes, and comparing averages, which three
builds a side cannot carry. We rejected two builds of all four mixes, which always costs eight.

**Consequences**: a middling score reads as cannot tell. "The Rust half as well" covers the language and the extra work together,
since one 300-line cap held both halves. The builds run on today's model, not the one that lost the parts.
