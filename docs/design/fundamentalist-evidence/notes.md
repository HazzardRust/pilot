# fundamentalist-evidence: design notes

- Friction sweep: 127 rows matching mutat|stryker|coverage across docs/design/*/run.json (script in the architect's scratch, regex over `what || evidence`). 2026-11 rows classified in architecture.md §3.
- Raw material for acceptance: idle-listen, merged at 106304ba (base 106304ba^1, head 106304ba^2 = 229d86f8). Stryker there: 3225 mutants over 7 files, exit 124.
- Practitioner sources: Petrović, Ivanković, "State of Mutation Testing at Google" (ICSE-SEIP 2018); Petrović et al., "Practical Mutation Testing at Scale" (IEEE TSE 2021): one mutant per covered changed line, surfaced in review, arid lines suppressed.
- Gate behaviour leaned on: scripts/gate.mjs:479 (cargo step unless selected), :497 (slot unless selected).
- Grandchild coverage: node --test children spawn `node bin/pilot.mjs`, whose V8 file lacks the test URL; hence one NODE_V8_COVERAGE dir per test file (L3).
- Overlap check against origin/feat/api-design-skill architecture §8: S2/S3 own agents/pilot-fundamentalist.md (API walk, items 1 and 4, principle 5, description) and README.md.
