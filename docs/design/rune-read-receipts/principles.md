# Principles review of rune-read-receipts at 69c36451

Principles review of rune-read-receipts (PR #228). Reviewed sha 69c36451 against origin/hazzardrust-pilot.

Case against: Rune reads every new field (seen, folded, recommended) with serde(default). A rename on the Node side produces green Node tests, green Rust tests (built from hand-written JSON) and no receipt on screen. Spec 3/4 asked for evidence from a seeded scratch deck; the S1 walking skeleton's end-to-end link was never tested. The feature could do without: the second isBehind scan per tab, the chat's raw-stamp fallback, the archive guard, and two of the three copies of the chord rule.
Decision verdicts: L1-L8, A1-A5 needed; L7 simplify (tab count, F1); S1 needed (evidence diverges, F6); S2 simplify (F1); S3 needed; S4 simplify (F8, F2); S5 simplify (F3); S6 simplify (F4, F7).

Verdict: 8 findings, 4 nits. Every kept fix: -14 lines from removals and +26 from tests, net +12.

Tools: Node diff coverage 100% (145 of 145); Node diff mutation 5 killed of 5; complexity exit 1 (queueView 16, threadView 11, renderHomePage 22, renderThreadPage 17, titled 15); jscpd 0 clones; knip cut at 20k chars, changed files undeterminable; madge 3 existing cycles, none in a changed file; Rust coverage/mutation/complexity/duplication not run (no Cargo.toml at root); check-slices clean; glossary-diff no candidates. No tool measured 14 of the 22 changed code files (all Rust, S4-S6).

Findings:
F1 tabs, Finding, subtraction/efficiency, deck/view/tabs.mjs:17: counted = shownOf+foldedOf always equals queue.length (status.mjs:510/515); 2x|queue| isBehind scans per tab per view. Fix: count: queueOf(reads.items).length and one.open.length; delete counted. -3
F2 Rune key map, Finding, efficiency, thread.rs:215-232: Thread::deserialize runs before the tx.focused() return; each keystroke in the reply box parses the whole thread. Fix: test Key::Command(','|'.') && !alt first, then deserialize. 0
F3 Rune key map, Finding, minimalism, reply.rs:686-693, reply.rs:832-838, chat.rs:185-192: the sends/key_repeat chord rule appears three times. Fix: one pub chord fn taking the send fn. -6
F4 Rune region fns, Finding, subtraction, chat.rs:153-156: raw-stamp fallback when since returns ""; thread.rs:518 has none; same input draws differently. Fix: drop the fallback arm. -3
F5 seenOf, Finding, minimalism, thread.mjs:129-133 vs render-parts.mjs:122-125: one receipt rule in two modules (accepted under L2). Fix: move seenOf to items.mjs; renderSeenBy reads seenOf(message)?.by; touches the HTML deck against L2. -1
F6 seen payload, Finding, depth, tests/deck/thread.rs:877-911, chat.rs tests:128-158: spec 3/4 evidence is a seeded scratch deck but both tests hand-write seen; Message.seen is serde(default) Option; a rename keeps every test green. Fix: one Rune test through support::Scratch seeding a delivered reply, asserting "Seen by pilot · T+". +25
F7 internal, Finding, depth, queue.rs:137-139: no test reaches the Jan/Feb branch of the date math. Fix: one assert across Feb/Mar. +1
F8 Rune region fns, Finding, subtraction, app.rs:503: s.query.screen != "archive" is dead; the view sends a non-null thread only on the thread screen (thread.mjs:188). Fix: delete the screen test. -1
N1 nit: head and draw each deserialize Thread per frame. 0
N2 nit: seenOf called twice per message in thread.mjs:168, chat.mjs:35. 0
N3 nit: T+100d10h is 9 chars vs time_ch 8. 0
N4 nit: since/epoch_secs live in queue.rs. 0
C1 consider, security: view-region payload served to Rune (thread/chat/queue/tabs.mjs); no slice security verdict covers them; spawn pilot:security-reviewer. 0

Friction: evidence runner picks stack by root manifest, so nested deck/rune got no Rust checks; knip whole-repo output cut; 3535-file checkout over 2 min; pilot worktrees remove printed kept live unsure for pilot-fund-rune-read-receipts.
Pushback: L7 added a view->ui import to keep one spelling while L2 left the receipt rule spelled twice; the slices let spec 3/4's seeded-scratch-deck bar pass on hand-written JSON.
