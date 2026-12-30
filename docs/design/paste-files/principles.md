# Principles review of paste-files at 3b71eb43d261ae300d2123e4f6c199c9822aaa7a

Principles review of paste-files (PR 301 at 3b71eb43): 6 findings, 5 nits. No decision needs dropping. Every fix is under 150 lines and two files, except F3, which touches three.

**1. The case against**

| id | case it is not needed | with less | verdict | evidence | net |
|---|---|---|---|---|---|
| L1 | paste could have its own route | second home for every limit | needed | spec 2 | 0 |
| L2 | limits could be new | two limit tables | needed | spec 4; `perOwner` still holds | 0 |
| L3 | process record | – | needed | no built line | 0 |
| L4 | process record | – | needed | no built line | 0 |
| A1 | a named list of formats | EXE or HEIC refused | needed | spec 4 | 0 |
| A2 | 25 MB | the 50 MB file fails | needed | spec 4, E14 | 0 |
| A3 | let agents attach too | agent hands the user a program | needed | E15 | 0 |
| A4 | text only as a download | source no longer opens | needed | spec 6 | 0 |
| A5 | always attach the picture | copied cells lose their text | needed | E1, E2; see N1 | 0 |
| A6 | process record | – | needed | no built line | 0 |
| A7 | let the browser name it | two `image.png` chips | needed | E6 | 0 |
| A8 | scan inside files | needs unpacking | needed | spec 6 | 0 |
| A9 | store all as `.bin` | the agent's line loses the type | needed | spec 5 | 0 |
| A10 | a sentence per kind | the window would have to sniff before refusing | needed | spec 7 | 0 |
| A11 | put the long text in the box | the flood spec 3 prevents | needed | spec 3 | 0 |
| S1 | – | no web paste | needed | spec 1, 8 | 0 |
| S2 | – | new formats refused | needed | spec 4-6 | 0 |
| S3 | – | no Rune paste | needed | spec 1, 7 | 0 |
| S4 | fold into S3 | Rune shows no link for a PDF | needed | spec 4; `client.rs:142` | 0 |

| surface | whole it belongs to | look-for it fails | findings | net |
|---|---|---|---|---|
| `pasteFiles`, `LONG_TEXT`, `MAX_BYTES` | `ui/js/media.mjs`; caller `inplace.mjs` | no test crosses the real entry | F1, N1 | +10 |
| `resend`, `notTaken` | `inplace.mjs`; callers `reply.mjs`, `move.mjs` | how much a caller must hold in mind | N2 | -8 |
| `sniff`, `limitRefusal`, `KINDS` | `media-limits.mjs` | held | – | 0 |
| `ingest`, `openMedia` | `media-store.mjs` | one decision shows in several modules | F3, F4, N3 | -5 |
| `GET /media` | `media-route.mjs` | same | N3 | in N3 |
| `renderFiles` | `render-media.mjs` | same | F3, N3 | in F3, N3 |
| `mediaLines` | `media-lines.mjs`, unchanged | held | – | 0 |
| `media::paste`, `drop_files`, `chips_over` | Rune `media.rs` | state that must mirror the deck's | F2, N4 | +6 |
| `is_media_url`, `media_el` | Rune client and media | held; the list is tested against `KINDS` | – | 0 |
| internal group (tests, docs) | – | duplicate helpers, missing records | F5, F6, N5 | -49 |

Strongest argument against: what a file is and what it may be called is decided once in the store, then again in the route, the page and Rune. I would have had the store clean the name and return the kind, so the readers only draw. The feature could do without `plainName`, the second kind lookup and a second Rust stand-in deck.

**2. Verdict**
6 findings, 5 nits. Taking them all removes about 46 lines net: about 65 removed, 19 added.

**3. Tools** (from the evidence runner unless marked)

| check | command | result | runtime |
|---|---|---|---|
| Node coverage and mutation | `pilot evidence --base origin/hazzardrust-pilot` | lines below | about 30 min |
| Node complexity | `eslint`, complexity 10 | 10 over; new or changed: `pasteFiles` 14, `sniffExt` 27, `ingest` 20, `renderFile` 11 | 11 s |
| Node duplication | `jscpd` | 4 clones, 0.59% | 24 s |
| Node dead code | `knip` | whole project, unfiltered; no use for this diff | 6 s |
| Node dependency shape | `madge --circular` | 5 cycles, none through a changed file | 16 s |
| Rust coverage | `cargo llvm-cov` | failed (exit 101): not installed | – |
| Rust mutation | – | not run: estimated over 15 min | – |
| Rust complexity | `lizard -C 10` | 6 over, none a new function | 3 s |
| Rust duplication | `jscpd` | 20 clones, 2.41% | 2 s |
| Rust dead code, dependency shape | – | no tool for this stack | – |
| the five named Node test files (run by me) | `node --test …` | 41 pass, 0 fail | 2 s |

`Diff coverage: 99% (532 of 536 changed lines)`; uncovered: `deck/ui/js/inplace.mjs` 118-121.
`Diff mutation: 2 killed of 4 mutants (0 survived, 2 timed out, 0 unviable, 29 left over budget)`. That is too few to say the tests are strong.

**4. Findings**

| id | surface | severity, verdict | principle | file:line | evidence and consequence | symptom | minimal fix | net |
|---|---|---|---|---|---|---|---|---|
| F1 | web paste | finding, needed | depth | `deck/ui/js/inplace.mjs:117-122` | Coverage shows the paste listener is never run, and no test fires a `paste` event. Every test calls `pasteFiles` directly. Remove the listener or `preventDefault` and the tests stay green while Ctrl+V is dead or pastes twice. | unknown unknowns | One test in `media-paste.test.mjs`: fire `listeners.paste` on a form never dragged over; a file is attached and prevented, short text is not. A missing assertion, so no removal. | +10 |
| F2 | Rune paste | finding, needed | maintainability | `deck/rune/src/regions/media.rs:37,39` | The web's two limits are tested against the deck's. Rune's are only tested against themselves and fixed literals. Raise `LIMITS` and Rune goes on refusing at 50 MB with every test green. | unknown unknowns | In `media_any.rs`, which already asks node for `KINDS`, also compare `MAX_BYTES` with the largest limit. `LONG_TEXT` would need `WHOLE_BYTES` exported. | +6 |
| F3 | `ingest` | finding, simplify | maintainability (clean once, at the entry) | `deck/ui/render-media.mjs:32-33`; `deck/media-store.mjs:92` | `plainName` strips direction marks for the web only. Rune's `plain_el` (`media.rs:1417`) draws `file.name` raw, so the mark E17 guards against reaches its label; its saved name is safe. Line breaks are already refused by `cleanName`. | change amplification | Strip `\p{Bidi_Control}` in `cleanName`, before its empty check; delete `plainName`; move the hostile-name test to `ingest`. Names already stored keep their marks. | -3 |
| F4 | `ingest` | finding, needed | Interface divergence | `deck/media-store.mjs:99-111,183` | `agentName` renames an agent's file (`fix.bat` to `fix.bat.txt`, also `page.html` to `page.html.txt`). The ADR says so; S2's Interface block and the spec do not. The code should stay. | unknown unknowns | One line in S2.md's `ingest` entry. | +1 |
| F5 | internal | finding, simplify | subtraction | `deck/rune/tests/deck/media_paste.rs:30-119` | A second stand-in deck, `settle` and `reply_box`, beside `media_drop.rs:30-111`. The new ones do all the old ones do. The file already imports `scratch_dir` and `client_at` from there. | change amplification | Keep one set, shared by both files. | about -50 |
| F6 | internal | finding, needed | terms | `GLOSSARY.md:340` | "Download-only file" has no `GLOSSARY-LOG.md` row (`unlogged`). The other term candidates are ordinary uses. | unknown unknowns | Add the row. | +1 |
| N1 | web paste | nit | readability | `deck/ui/js/media.mjs:268-272` | I ran it: a file copied as `image.png` with no text beside it becomes `pasted-image-1.png`, and pasted twice it gives two chips. S1 behaviour 4 says a copied file keeps its name. I know of no reliable way to tell it from a screenshot. | cognitive load | Say so in S1's Misses; drop the unused `type` and `lastModified` options. | 0 |
| N2 | `resend`, `notTaken` | nit, simplify | readability | `deck/ui/js/inplace.mjs:27,71` | `notTaken` takes 7 positional arguments, one passed as `null`; `sent` exists only to tell sent files from later ones. | cognitive load | Keep the page whenever the box holds any file, and drop `sent`. Cost: a refused reply with files no longer loads the deck's own reason, and a lost one is not re-posted by itself. | about -8 |
| N3 | `openMedia` | nit, simplify | modularity | `deck/media-route.mjs:74-83`; `render-media.mjs:47-48` | The route looks the kind up again and `serve` changed shape for it. The page reads the kind from `KINDS`, then from the stored type. | change amplification | `openMedia` returns `kind`; the page uses `KINDS` alone. | about -4 |
| N4 | Rune upload | nit | efficiency | `media.rs:755` | `bytes.to_vec()` copies a pasted picture, up to 32 MB, on every upload and Retry; `Client::upload` only reads a slice. | none, so a nit | `upload` takes `&[u8]`. | 0 |
| N5 | internal | nit | readability | `deck/ui/js/media.mjs:5-12` | The header covers drops only and says Send "is off"; paste is missing and Send now keeps the focus. | cognitive load | Reword. | +1 |

**5. Friction**
- `pilot evidence` took about 30 minutes and tested 4 of 33 mutants. It also reported `audit-pick.test.mjs` and `daemon.test.mjs` red on the base, and 6 of 65 test files not run.
- `check-slices.mjs` flags S1.md:35-36 and S3.md:34-35 for their wording.

**6. Pushback on the brief**
Spec 8 and the failed-reply handling (8b90b8f6) grew S1 well past pasting. No spec line covers the failed-reply part, though it stops files being lost. I would add one, or QA has nothing to check it against.

**Not checked**
- Rust: I ran no build or test, and there is no coverage or mutation. Rust findings are from reading.
- No real clipboard, browser or Rune window.
- Whether a `pilot land` was running: the runner did not check before its heavy run, and my own check errored, so the timings may include contention.
- Whether F6's row is added at landing.

My worktree is removed. Nothing was written in pilot-feat-paste-files.
