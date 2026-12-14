# Principles review of fewest-user-steps at 07988ee05f1a28f9e10a55aa6d70b3cd6049a4bc

fewest-user-steps principles review at 07988ee0: 5 findings and 5 nits, together about -12 lines (code) plus about +15 (glossary).

Case against: every L, A and slice needed except L6 simplify (view/thread.mjs:159 sends `shell`, nothing reads it) and A11 simplify (views disagree: F1). Against: L6 rejected two copies of one rule, then S10 built two copies of the Copy rule (Rust fences/step_span/copyable beside JS fenceLines/renderStepText), already drifted (F1). Would have had the view send each block's copy text; an added slice now, too big for a fix.

Tools: diff coverage not run (selection 66569 characters of argv, over 24000); diff mutation not run (no coverage); complexity: withHumanStep 15, tickStep 11 new or grown; jscpd 4 clones, 30 lines (0.29%); knip repo-wide 932 unused files, no reading on changed lines; madge 3 cycles, none added; Rust not run by the runner (no root Cargo.toml); check-slices 10 ok; glossary-diff 20 plain-English avoid hits, not findings.

F1 Copy, modularity/DRY, render-cards.mjs:73-74, markdown.mjs:380 vs thread_table.rs:78-94: web draws a button on every span and copies any char; Rune copies the first span only and refuses bidi, zero-width and control text. Fix: web button on the first span only, skip text matching Rune's hidden-char class. +5
F2 internal, subtraction, markdown.mjs:383-391: copyText exported, only copy-code.test.mjs reads it; test 3 compares through fenceLines both sides, cannot fail. Fix: delete copyText; assert data-copy against literals. -10
F3 Rune protocol, subtraction, view/thread.mjs:159; view-thread.test.mjs:316: 'shell' sent, Rune reads only `where`. Fix: drop 'shell' and its assertion. -2
F4 glossary, readability, GLOSSARY.md: Review walkthrough, Owed step, Strike, Tick have no entries; tick is Window's _Avoid_ word. Fix: 4 entries plus a GLOSSARY-LOG row. +15
F5 depth, copy-code.test.mjs:39-44: expected value comes from the code under test; covered by F2. 0
N1 walkthrough-shape.mjs:51; fenced-commands.test.mjs:100: SHELL_WORDS exported and frozen only for an isFrozen assertion. Fix: unexport, drop freeze and assertion. -2
N2 store-steps.mjs:59: typeof done !== 'boolean' unreachable from the one caller. Fix: delete. -1
N3 runs.mjs:742: humanStepGap(step) computed twice. Fix: one const. 0
N4 walkthrough-shape.mjs:86; runs.mjs:41: run-record module depends on the walkthrough module for the Human-step rule. Fix: name the coupling in walkthrough-shape's header. 0
N5 render-cards.mjs:51,61,85; view/thread.mjs:170; store-steps.mjs:68; thread.rs:213: tick test repeated 5 times; Rune recounts owed. Fix: send owed in stepsView as cardOf does; drop the Rune recount. -2

No security consider row. Friction: pilot evidence gave up on coverage (argv over 24000) and printed no final evidence line; knip repo-wide output useless for a diff; the runner skips Rust with no root Cargo.toml. Pushback: L6's no-second-copy should have bound S10. Reviewed sha: 07988ee05f1a28f9e10a55aa6d70b3cd6049a4bc
