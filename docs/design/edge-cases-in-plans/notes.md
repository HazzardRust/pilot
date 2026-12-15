# edge-cases-in-plans: design notes

- `pilot tickets` printed the pilot's guesses ("(4 slices)", "(6 slices)") to the architect in its merge step, and the merge reply said "10 slices": the bias spec 9 removes, seen first-hand in this run.
- check-slices reads every §2 table row as a spec line (`scripts/check-slices.mjs:223`); status-line-truth's §2.1 passed only because each row happened to hold a numeral (probe: check-slices on that plan, 0 problems).
- `deck/server-tools.mjs` is 797 lines and `deck/store-items.mjs` 792 against the 800 bar: both deck checks are placed so neither file grows.
- Prompt pins before (`node scripts/measure-prompt.mjs`, own share/pin): pilot 7721.5/7721.5, architect 11246.25/11246.25, QA 5619.25/5620.5.
