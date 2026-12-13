# Principles review of deck-shows-every-ask at 90288808

Fundamentalist report, deck-shows-every-ask at 90288808: 3 findings, 5 nits. The kept fixes net about -30 lines.

Strongest case: "read as typed" is a property of how Rune draws markdown, yet the feature made it a choice each caller makes again. Now two functions do almost the same job, and an archived walkthrough's batch replies (archive_detail.rs:172) and every resolution (thread.rs:662) still merge their lines, which is the #254 fault on another screen. I would have changed theme::markdown once and deleted markdown_as_typed. Beyond that, the feature needs little it does not already have: the S3 removal is good, and the rest is two test-harness copies and one duplicate test.

Case against: L1, L2, L4, L5, ADR 0280, A1-A4, S1-S6 needed (net 0); L3 simplify (-4).

TOOLS: install npm ci exit 0 4.7s; coverage `Diff coverage: 100% (102 of 102 changed lines)` 19m39s; mutation `Diff mutation: 6 killed of 6 mutants (0 survived, 0 timed out, 0 unviable, 0 left over budget)`; complexity renderHomePage 22, renderThreadPage 14, titled 15, threadView 12, none raised by the diff; duplication jscpd "1 exact clones with 7 duplicated lines" (location not given); dead code knip nothing on changed lines; deps madge 3 cycles all pre-existing; Rust: `no tool for this stack` (no root Cargo.toml, crate under deck/rune/); slices: S6.md:20 `rewrite-check needs exactly one "Rewrite check:" line, found 0`, S6.md:22-23 behaviour-symbol; glossary: 8 avoid candidates in pilot-qa.md:157-182, all plain English, none kept.

FINDINGS:
F1 theme::markdown | finding | modularity / DRY (L3) | theme.rs:483-486; thread.rs:662; archive_detail.rs:172,183 | archive_detail.rs:172 draws a thread's replies with soft breaks; thread.rs:662 the resolution | minimal fix: fold typed_breaks into theme::markdown and delete markdown_as_typed (cost: queue excerpt and tickets spec keep breaks), or switch thread.rs:662 and archive_detail.rs:172 to markdown_as_typed (net 0) | -4
F2 internal | finding | subtraction (DRY, third copy) | tests/deck/thread_breaks.rs:9-16, thread_walkthrough.rs:9-13 | fn thread_only copied from tests/deck/thread.rs:15 | move into tests/deck/support/mod.rs | -14
F3 internal | finding | subtraction (test) | tests/deck/thread_breaks.rs:51-61 an_agent_message_keeps_its_lines | thread.rs:996 asserts the same | delete it | -11
nit linked | readability | view/thread.mjs:28-32 | one 130-character return, missing space in ?title | split in two named lines | 0
nit Rune draw | consistency | thread.rs:525 vs render-parts.mjs:201 | Dir vs working directory: | use the HTML label | 0
nit threadView/draw | minimalism | thread.rs:109 derive Default under Option | drop Default | 0
nit QA prompt test | subtraction | pilot-agents.test.mjs doesNotMatch … what was built, the tip | delete the two lines | -2
nit slices | process | slices/S6.md:20-23 | no Rewrite check line | add the line | +1
Not a finding: S4 prose pins stand (enforcement is prompt only); Rune step list for wizard walkthroughs is a choice, not a regression; login guarded by refuseCredentials (view/thread.mjs:150).

PUSHBACK: L3 should have been locked as "Rune's markdown keeps typed breaks", a property of the module; S6 was added without a Rewrite check.
