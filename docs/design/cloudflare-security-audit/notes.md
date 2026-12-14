# cloudflare-security-audit: design notes

- Upstream read from a shallow clone at `b76cf16` in a scratch directory. Nothing in it was run except
  pilot's own `retiredHits` over its files (29 hits, `scripts/vocabulary.mjs`).
- Network surface: `fetch` appears only in `deps/scan-deps.cjs` (:558, :564, :571, :707, :746). `gate.cjs:782` holds the
  SARIF `$schema` URL as a string literal.
- `advise.cjs:33` requires `scan-deps.cjs` for lockfile collection (no network on that path), but loading it
  ships the fetch code, so advise is out.
- Upstream's host route keeps `{{BUDGET}}` as the one placeholder (`diff-review/host-contract.test.cjs`); the
  generated `instructions.host.md` uses 40.
- Upstream sweep driver rules worth carrying into the sweeper verbatim: save each reply once and unchanged;
  never edit a result file; trust the results directory over a context summary (UNIT-REVIEW.md:113-120).
- Security-reviewer frequency in this repo: 536 of 968 slice files name it (grep of `docs/design/*/slices`).
- Open with `main`: `itm_0b4f84759fe0` (per slice, per ticket or both). A per-ticket answer re-cuts S1's
  wiring and adds one slice in the co-pilot's review step, which overlaps the overhaul's pivot.
