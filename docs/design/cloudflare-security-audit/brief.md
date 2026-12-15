# cloudflare-security-audit: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout; never work in it)

## Base

feat/cloudflare-security-audit (cut from `hazzardrust-pilot` at the design tip, after code-review-overhaul has landed there).

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/cloudflare-security-audit`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

## Upstream

`https://github.com/cloudflare/security-audit-skill` at commit `b76cf16b6b6b9d386f37ca15dbc8b4d292c9a7f6`, MIT.
Clone it into a new empty scratch directory, never into the repository. Run upstream code only from outside its
directory, by path (`node -e 'process.stdout.write(require(process.argv[1]).hostMethod())' <path>/build-packet.cjs`).
Never copy `deps/scan-deps.cjs`, `advise.cjs`, `delegate/`, `bench/` or the CI examples.

## Hazards

- `node bin/pilot.mjs deck --help` starts a deck instead of printing help: never run it.
- Never check out, restore or write in a worktree the run did not create.
- `node scripts/vocabulary.mjs check` refuses untracked paths: stage first. Upstream text uses a retired word (S2 owns the exception).
- Pinned upstream files are byte-for-byte: no provenance header, no line-ending change (`.gitattributes` if needed).
- code-review-overhaul's pivot edits the same concluding step and per-slice review text as S4 and S5: read the landed text, not the design.
- `electrical-sales` is the user's repository: read-only, a throwaway worktree, nothing changed or fixed (QA, L13).

## Known flaky tests

None recorded this session; report any you find.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFp79SgrLA8H63dAqCW

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(cloudflare-security-audit): S1 the security reviewer reviews a diff by Cloudflare's method`
- Slice: `feat(cloudflare-security-audit): S2 the pinned method tree plans units on a real repository`
- Slice: `feat(cloudflare-security-audit): S3 a security sweep names a planted defect`
- Slice: `feat(cloudflare-security-audit): S4 a feature's whole diff gets one security review, and Gate 2 says what it found`
- Slice: `feat(cloudflare-security-audit): S5 a slice integrates with no security verdict`
- Fix round: `fix(cloudflare-security-audit): <what>`
- Feature: `feat(cloudflare-security-audit): Cloudflare's security method, once per feature, and an on-request security sweep`
