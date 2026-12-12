# evidence-trailers: design notes

- Merge step: itm_59556832a57e, merged none. Candidates 231c (idle nag, lanes/agents), ca96 (analyst definitions),
  7024 (store-core gate hold, pilot.md handover), 3868 (session-start retry), 8a5d (stoppers) share no file with the
  run record or integrate. #204 (stoppers-recount) and #205 (handoff-trace) touch neither, per their plans.
- `pilot.md:426`'s rule that the pilot single-quote each evidence line in Bash stays for argv use; the default path
  after S2 passes no line through a shell.
- `deck/store-codec.mjs` folds paths only; `trailers` is prose and needs no codec entry.
- Hook clip: `slices` precedes `next` in `RECORD_ORDER`, so a slice-row cell of evidence would have pushed `next`
  past the 16,000-char clip on a 20-slice run (L2).
