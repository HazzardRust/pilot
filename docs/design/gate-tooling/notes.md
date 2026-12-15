# gate-tooling: design notes

- f798732 (land-pulls-main) was red only on `spawns over 13897` (13984 on CI). Its refusal `Fixes: checks red at f798732 is not a failed check` shows the co-pilot pasted the check line as the check name: the claim form was not discoverable (spec 5).
- `scripts/integrate.mjs` is 787 lines against `scripts/test/line-bar.test.mjs`'s 800: S2-S4 carry per-slice line budgets.
- `TEST_GLOB` feeds `gate.mjs` selection and `count-spawns.mjs`; the spec glob is proof-only (L3).
- Draft PRs into `feat/**` skip the gate job (gate.yml `if`), so a slice-to-feat draft PR is no way to get CI on a slice tip; dispatch is (L11).
