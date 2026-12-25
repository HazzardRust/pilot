# Principles review of deck-in-memory at 3d2af1be

Condensed by the co-pilot; verdicts, places and numbers as reported. Principles review of PR 297 at 3d2af1be: 6 findings and 5 nits, none of them a reason to rebuild. Diff coverage and diff mutation did NOT run, so missing assertions were not measured.

Case against. Needed: L1-L8, A1-A5, S1-S3, S5-S9, S11, S12, S13. Simplify: L9 (F2), S4 (F1), S10 (F6). Strongest argument: after S10 one save depends on five identity checks (revision, database file, user_version mark, deck.json stat, the file a tree came from), which protect against another process replacing the store; yet import, restore and write-back all refuse while a deck serves (store-move.mjs:230, store-restore.mjs:45). What I would have built: the daemon holds the store's lock for its whole life and only the revision check stays.

Verdict: F1 to F5 remove about 87 lines. F6 would remove about 130 more, over the small-diff limit, and is the user's call. Net-line figures are estimates.

Tools: diff coverage not run (selection is 75388 characters of argv, over 24000); diff mutation not run (no coverage); complexity 55 errors, mostly older code; duplication 116 clones, 2.46%; dead code no usable signal (no knip config); dependency shape 7 cycles, one through store-file and store-read-as; tests 100 pass, 0 fail, 2 skipped; cost probe at 700 and 7000 threads: save p50 7.6 and 42.6 ms, read 0.36 and 0.41 ms, take-over 0.3 and 3.7 s.

Findings: F1 write-line.mjs:31 holdWrites has no production caller. F2 inplace.mjs:47 the page keeps a refused form only by the text 'Not saved: '. F3 store-takeover.mjs:30, store-move.mjs:305, store-text.mjs:35 and :41 list the database's files in three ways. F4 architecture.md sections 3 and 8 and S6.md:22 are out of date. F5 store-rows.test.mjs:73 and :77 read prepared statements. F6 store-tree.mjs:83-122, store-takeover.mjs:58. Nits N1 retryAfterWrite, N2 off-main.mjs:11 cycle, N3 three parses in a take-over, N4 keyed walks every row, N5 two mocked races.

Known gap (Linux and macOS, import --replace): record it, do not code for it.
Pushback: S10 should have gone back to the user as a design question; run coverage and mutation once over the store files alone before Gate 2.
