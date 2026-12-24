# Design notes: build-in-layers

- The cut, the slice files, the ADR and `brief.md` are written. What is left: A9's answer, the verdicts, then the routine red. No full test suite: the computer is shared.
- **How the sizes in section 3 were measured**: agents tied to a slice by the brief's `feat(<slug>): S<n>`; feature sizes by `git log --numstat` without `docs/design`, `vendor/` and `package-lock`.
- **This plan has no `Expected size:` line on purpose.** The comparison would otherwise count it as layer-built.
- **`Review:` rows** live in a record's `trailers` for 8 of 230 runs and in commit trailers for the rest. Read them with `scripts/review-stats.mjs`' parser, not by hand.
- `bin/pilot.mjs` is 836 lines; `scripts/test/line-bar.test.mjs` reads only `scripts/` and `hooks/`.
- About 65 test lines post a Gate 1 body with a `Base:` line. S1 adds the size line there; that is about 130 of its 500 lines.
