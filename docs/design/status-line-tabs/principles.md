# Principles review of status-line-tabs at ad1bae7b527b6de8db25dccbaa8138b52e5ec0a3

Principles review of status-line-tabs at ad1bae7b527b6de8db25dccbaa8138b52e5ec0a3: 7 findings, 3 nits, none needing a design change; the kept fixes remove about 15 lines net.

Tool evidence is weak: Node coverage and mutation gave no usable answer, and nothing ran on Rust. The findings come from reading the code plus one probe (F1).

**1. The case against**

| id | case it is not needed | with less | verdict | evidence | net |
|---|---|---|---|---|---|
| L1 | process record | - | needed | no built line | 0 |
| L2 | process record | - | needed | no built line | 0 |
| L3 | process record | - | needed | no built line | 0 |
| L4 | scroll sideways instead | cells still cut | needed | spec 9 fails | 0 |
| L5 | keep the count alone | no percentage | needed | spec 3 fails | 0 |
| L6 | each client builds its own | bands in 3 places again | needed | spec 1, equal texts | 0 |
| L7 | one set of bands for all | ctx red at 95% of the mark, not at it | needed | spec 2 names no thresholds; S1's guard-band test fails | 0 |
| L8 | keep numbers on tabs | `D1` drawn | needed | spec 5 fails | 0 |
| A1 | keep model and folder | extra words | needed | spec 1, same words | 0 |
| A2 | always the folder name | long names | needed | spec 6, 7 fail | 0 |
| A3 | flat 260,000 | a 200k window never reads 100% | needed | spec 3, hand-off mark | 0 |
| A4 | round ctx to nearest | 259,999 reads 100% | needed | spec 3, rounded down | 0 |
| A5 | one unit | `4h` | needed | spec 1's text fails | 0 |
| A6 | ctx on the overview | another session's ctx | needed | spec 1, ctx is the session's own | 0 |
| A7 | blank when the deck is down | figures lost | needed | spec 4, past reset is unknown | 0 |
| A8 | drop the numbers | Create loses its folder list | simplify | store-core.mjs:372, return value unread (N1) | 0 |
| A9 | no fallback name | blank tab | needed | spec 6; its cache is wrong (F1) | 0 |
| A10 | drop `feature` | status heading loses it | needed | spec 6, only the tab ignores it | 0 |
| S1 | merge with S2 | - | needed | spec 1, 3 | 0 |
| S2 | poll only, no ask on a move | ctx unknown up to 30 s after a move | simplify | live.mjs:414 (F3), time.mjs:54 (F4) | -13 |
| S3 | leave Rune | old words | needed | spec 1 | 0 |
| S4 | names only | numbers left | simplify | render-pages.mjs:233 (F5) | -3 |
| S5 | column width only | paths in cells still cut | needed | spec 9 | 0 |

| surface | whole it belongs to | look-for it fails | findings | net |
|---|---|---|---|---|
| `usageLine`, `lineText` | hooks/lib | none | - | 0 |
| printed status line | the statusLine command | none | - | 0 |
| `readUsage`, `/api/usage`, `usageView` | deck reads | none | - | 0 |
| page script installs | deck/ui/js | order of calls the caller must know | F3, F4 | -13 |
| `renderUsage`, page renderers | deck/ui | none | F5 | -3 |
| `tabNames`, `deckChoices`, `tabsOf` | deck/tabs | a stale answer hidden from the caller | F1 | 0 |
| `/api/view` `code` fields | the Rune view | what can never be taken back | F2 | 0 |
| `deck_status` answer and schema | MCP tools | none | - | 0 |
| Rune usage and tabs regions | Rune window | none | - | 0 |
| `draws_breaks`, `copy`, reply column | Rune thread | none | F7, N2 | 0 |
| agent rules, glossary, ADRs | rules text | none | F6, N3 | +4 |
| internal | store | none | N1 | 0 |

APIs missing: none. Not needed: `onUsageMoved` (F3).
Strongest argument against: L6 says one builder decides the words, but `unknown` and ` - ` are still written in usage-line.js, ui/js/usage.mjs, render-rail.mjs and usage.rs. I would have kept the same design: a client needs `unknown` when a segment expires offline.
It could do without the late-bound usage hook and the future-time branch.

**2. Verdict**: 7 findings, 3 nits. About -15 lines if you take every finding; N3 adds about 3.

**3. Tools**

| check | command | result | runtime |
|---|---|---|---|
| coverage, Node | `pilot evidence --base origin/hazzardrust-pilot` | `Diff coverage: 14% (151 of 1018 changed lines)`. Not usable: 142 of 178 test files not run, over budget | about 17 min |
| mutation, Node | same run | `Diff mutation: 0 killed of 6 mutants (0 survived, 6 timed out, 0 unviable, 12 left over budget)`. No survivors listed; no verdict | same run |
| complexity | `npx eslint --rule complexity 10` | 34 over 10 across the changed files, not split by changed lines. None in tab-names.mjs, usage-line.js or ui/js/usage.mjs | not clocked |
| duplication | `npx jscpd` | 29 clones, 1.25%; locations not printed | not clocked |
| dead code | `npx knip` | no config, 1002 "unused files": noise | not clocked |
| dependency shape | `npx madge --circular` | 6 cycles; none includes a module this feature adds | 7.7 s |
| all six, Rust | none | not run: the runner looks for Cargo.toml only at the root | - |
| terms | `glossary-diff.mjs` | 7 `avoid`, all plain English; 1 `unlogged` (F6) | not clocked |

**4. Findings**

| id | surface | severity | principle | where | evidence | symptom | fix | net |
|---|---|---|---|---|---|---|---|---|
| F1 | `tabNames` | finding | maintainability | deck/tab-names.mjs:11-14 | The cache also keeps "no repository" until the daemon restarts. Probe: named a folder before its worktree existed, then created it; same process still says `pilot-x` while `repoOf` finds `pilot`. Breaks spec 6 for a re-created worktree or a later `git init` | unknown unknowns | Cache only a found repository. Keep the cache: a worktree lookup took 2.4 ms, a miss 0.05 ms | 0 |
| F2 | `/api/view` | finding | modularity | deck/view/tabs.mjs:25; S4.md Interface | The comment says every region's `code` is for an older Rune window. Today's window reads it as its only name in queue.rs:48, strip.rs:48 and thread.rs:53. Only the tab strip's `code` is legacy. Removing them on that comment breaks the current window | unknown unknowns | Correct the comment and the S4 line. The field stays | 0 |
| F3 | page scripts | finding | subtraction | live.mjs:160,414; page.mjs:46; deck.mjs:17 | A no-op `askUsage` is replaced later by a setter passed through page.mjs. `usage.mjs` needs nothing from the page scripts, so it can be installed first | cognitive load | `install(window, installUsage(window).ask)`, passed on to live; drop the setter. live.test.mjs:1702 passes the ask in | about -9 |
| F4 | page scripts | finding | subtraction | ui/js/time.mjs:54 | The `'in '` branch served the reset times this feature removed. Every remaining caller passes a past time, and I found no test for it | cognitive load | `if (ms < MINUTE) return 'now'`, then only `ago`; trim its comment | about -4 |
| F5 | page renderers | finding | subtraction | ui/render-pages.mjs:233-238 | The comment says the strip draws the numbers and the thread page is handed the map. Both are now false | cognitive load | Delete those sentences; say Create reads it | -3 |
| F6 | rules text | finding | terms | GLOSSARY-LOG.md | `unlogged changed Deck number`; no status-line-tabs row | unknown unknowns | Add the row with `glossary-log.mjs append`; a missing record cannot be a removal | +1 |
| F7 | reply column | finding | depth | thread_breaks.rs, `eight_columns_at_800_stay_past_the_pane` | `cut > 0.5` requires the defect. A layout that fits all 8 columns fails it, against S5's `Rewrite check: any layout that keeps a reply inside the pane` | change amplification | Keep only `cut < 56.0` and rename it | 0 |
| N1 | internal | nit | subtraction | store-core.mjs:372-388 | No caller reads `mintDeckNumber`'s return value now | cognitive load | Return nothing | 0 |
| N2 | reply column | nit | depth | thread_table.rs, `a_cells_links_get_no_break_marks` | Calls `draws_breaks` directly, past S5's `app::view` | change amplification | Read the drawn cell text through `deck()` | 0 |
| N3 | rules text | nit | terms | GLOSSARY.md | "Tab name" (artefact §4) has no entry | unknown unknowns | Add it, if you count it as lasting | about +3 |

No finding moves an L or A decision. F1 fixes how A9 is built, and N1 leaves A8 standing. All fixes together fit under 150 lines but touch more than two files.

**5. Friction**

| what | evidence |
|---|---|
| `pilot evidence` spends its budget before it answers | about 17 min, 142 of 178 test files skipped, all 6 mutants timed out |
| The runner cannot check Rust here | Cargo.toml is in deck/rune, not the root |
| `check-slices.mjs` fails on this artefact | it reports S2.md and S4.md at 61 and 62 lines, over its limit of 60 |

**6. Pushback on the brief**: it calls the view's `code` field a leftover for an older window. That holds only for the tab strip (F2). A later cleanup acting on that wording would break the Rune cards, strip and thread header. Also, do not read this review as mutation-tested: Rust rests on its own suite and my reading alone.

My worktree is removed.
