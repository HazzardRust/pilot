# Vendoring ledger: the security method

The security reviewer's diff method, `skills/security-diff-method/SKILL.md`, is generated from Cloudflare's
**security-audit-skill** at commit `b76cf16b6b6b9d386f37ca15dbc8b4d292c9a7f6`
(<https://github.com/cloudflare/security-audit-skill>, committed 2026-12-09). It is MIT, Copyright (c) 2025-2026
Cloudflare, Inc. The upstream has no release tags, so the commit stands in for the version. The MIT text
travels in `THIRD-PARTY-NOTICES.md`.

No path names the upstream (L7, ADR 0011). The header and row formats are the ones `vendor/methodology.md`
defines, and this fragment adds one table, `## Pinned files`. Under it `scripts/test/security-method.test.mjs`
checks each adopted file's sha256, as the upstream's host contract asks ("check their hashes",
DIFF-REVIEW.md:163, L4).

## Vetting

At `b76cf16`, from a shallow clone in a scratch directory outside the repository. Upstream code was run only
by path from outside its directory, and only to generate the method text.

| Checked | Found |
| --- | --- |
| Licence | `LICENSE` at the root: MIT, Copyright (c) 2025-2026 Cloudflare, Inc. |
| What the repository ships | `skills/security-audit/`: 20 markdown files, 14 `.cjs` scripts with their tests (Node, no dependencies), `delegate/` (a Python source and `run-agents.cjs`), `deps/`, `diff-review/` with CI examples, `unit-review/`; `bench/` (a Python harness) |
| Hooks, `.mcp.json`, plugin manifest | none. It is installed by copying the skill directory |
| Credentials, environment | none in any file. `delegate/run-agents.cjs:120` reads `XDG_CONFIG_HOME` and `deps/scan-deps.cjs:492` reads `GOPRIVATE`; neither is taken |
| Network | `deps/scan-deps.cjs` alone calls `fetch(` (OSV and package registries); `bench/curate.py` and `bench/history.py` fetch too. No file requires `http`, `https` or `net`. No Cloudflare endpoint, no telemetry. None of these is taken |
| Process starts | `git` through `execFileSync`, no shell, in `diff-review/build-packet.cjs`, `unit-review/plan-units.cjs` and `unit-review/cross-unit.cjs`; `advise.cjs` and `delegate/run-agents.cjs` start other processes and other agent CLIs. No script runs at review time (L2) |
| What is taken | the diff method: `hostMethod()` of `diff-review/build-packet.cjs` and `reviewerSection()` of `attack-classes.cjs`, generated once at the pinned commit. The method tree: the 4 sweep scripts, the 6 scripts they load and the 26 markdown files they read, unchanged (L11): ~678KB in all, the scripts ~372KB. None calls `fetch(` or loads `http`, `https` or `net`; the scripts start only `git`, through `execFileSync` with no shell |

## What was not taken

| Left behind | Why |
| --- | --- |
| `build-packet.cjs` and `gate.cjs` at review time, the packet and the gate's JSON report | the host route (DIFF-REVIEW.md:159-173) needs only the method text; a script run per review starts a process and returns a second report format (L2) |
| The method's `## Output` section and `review-schema.json` | the review contract's `## Report` is the one report; the reviewer's field map says where each upstream field goes (A3) |
| `diff-review/verify.md`, the upstream's second check | the review contract's `## Verify` is the one validation step (A3) |
| `companionSection()` and `frameworkSection()` | they need the changed files passed to a builder at review time (L2) |
| `delegate/`, `run-agents.cjs` | they start other agent CLIs; pilot runs on Claude Code subagents on the subscription (L3) |
| `deps/scan-deps.cjs`, `advise.cjs` | the dependency check calls the network; `advise.cjs` loads it (spec 2) |
| `bench/`, the CI examples | a Python harness and pipelines pilot does not run |
| Every `*.test.cjs` and `*.test.py` | the upstream's own tests; pilot runs none of them (they ran green at the pin when it was taken) |
| `validate-findings.cjs`, `validate-coverage-ledger.cjs`, `report-schema.json`, `diff-review/review-schema.json` | the six-phase audit's validators; no sweep script loads them |
| `SKILL.md`, `DIFF-REVIEW.md`, `UNIT-REVIEW.md`, `DELEGATION.md`, `HUNTING.md`, `RECONNAISSANCE.md`, `THREAT-MODEL.md`, `VALIDATION-AND-REPORTING.md`, `ORG-CONTEXT-TEMPLATE.md` | guidance for a person or a driver; no sweep script reads them. UNIT-REVIEW.md's "In an agent session" is adapted, not copied, as `skills/security-sweep/SKILL.md` (S3) |
| `diff-review/instructions.host.md` | `build-packet.cjs --write-host-instructions` writes it; no script reads it |

## Vendored files

| File | Upstream | Adapted | What changed and why |
| --- | --- | --- | --- |
| `skills/security-diff-method/SKILL.md` | `security-audit-skill b76cf16 - skills/security-audit/diff-review/instructions.md` | yes | Generated, never hand-edited. The body is `hostMethod()` (instructions.md before `## Output`, with `prompt-parts.md` in place), a blank line, then `reviewerSection()` of `attack-classes.cjs`. `{{BUDGET}}` is set to 40 tool calls, the upstream's `BUDGET_MAX`. A skill frontmatter and the provenance header sit above it. The security reviewer preloads it and maps its fields to the contract's report (L2, A3) |
| `skills/security-sweep/SKILL.md` | `security-audit-skill b76cf16 - skills/security-audit/UNIT-REVIEW.md` | yes | The section "In an agent session" and the steps it drives, rewritten for Claude Code subagents on the subscription (L3). The advise step is dropped, because `advise.cjs` loads the dependency check (A6). The session plans and asks the user; one `pilot:security-sweeper` drives the rest with `pilot:sweep-reviewer` children, at most 8 at once (A4). The output goes outside the repository, and the session gets its path and counts, with no deck item and no tickets (A5). The dependency check, its passes and round 2 are gaps, never run (A6). Every agent runs on Opus (L10) |

## Pinned files

The diff method's skill, then the pinned method tree: the files the four sweep scripts
(`unit-review/{plan-units,merge-units,cross-unit,final-report}.cjs`) load or read, copied byte for byte under
`skills/security-sweep/method/` with the upstream's layout kept (L11). They carry no provenance header, because
one would change bytes the scripts hash into `skillVersion()` and embed in packets; this table is their
provenance. Every file in the tree has a row, and `security-method.test.mjs` fails on a file with none.

| Path | Upstream | sha256 |
| --- | --- | --- |
| `skills/security-diff-method/SKILL.md` | `diff-review/instructions.md`, generated | `c7925b7d1e0a425a040abc0eaaf091455fd8a35e253bc8b6a689743746e4337d` |
| `skills/security-sweep/method/AI-AND-LLM.md` | `AI-AND-LLM.md` | `0e70f2a50c43e995def852bec686f101104599644d8f9930743eecebfed31545` |
| `skills/security-sweep/method/ATTACK-CLASSES.md` | `ATTACK-CLASSES.md` | `981e92c8a61d6027f291cc63ab174e5e6ecc4ea7f34aefc0332bf6618fe979b7` |
| `skills/security-sweep/method/CLIENT-SIDE.md` | `CLIENT-SIDE.md` | `7b53a42545a59b3a956a1d62ea93d511e7a893a8545d91343208710203a9325a` |
| `skills/security-sweep/method/CLOUD-AND-DEPLOYMENT.md` | `CLOUD-AND-DEPLOYMENT.md` | `31a451fda67223aa246357dfa9d956095e9d996e0533cad33332a3db213ec4cb` |
| `skills/security-sweep/method/DATA-ISOLATION-AND-LIFECYCLE.md` | `DATA-ISOLATION-AND-LIFECYCLE.md` | `b738277d8e6916ef29f01fec895639c8e77e3357c2d03d4a739c30bba20fe3cc` |
| `skills/security-sweep/method/DESKTOP-MOBILE-AND-LOCAL-IPC.md` | `DESKTOP-MOBILE-AND-LOCAL-IPC.md` | `2b2c2e34d4030b8029878c09745a204ced38f25dbc38037626ec5fad77d5fcc8` |
| `skills/security-sweep/method/FRAMEWORK-DEFAULTS.md` | `FRAMEWORK-DEFAULTS.md` | `f06078c701b67ac345e48033e026fa3b1d25ad4e5b42f4b706a5b54dac1bc667` |
| `skills/security-sweep/method/MEMORY-SAFETY-AND-BINARY.md` | `MEMORY-SAFETY-AND-BINARY.md` | `152ebc802fb7b8cf907a924e57e9d4eca71523a1c9ae920fab51137113e6f2a1` |
| `skills/security-sweep/method/PROTOCOLS-RPC-AND-MESSAGING.md` | `PROTOCOLS-RPC-AND-MESSAGING.md` | `58473f98f70b6de1ae09d4b5f720bccd4ee96b5a0ffe795818d90cf335cdb961` |
| `skills/security-sweep/method/RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` | `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` | `70eecfd82e8226d63405c6e69bff9aaba2b37069761caf0b9d94027858c89095` |
| `skills/security-sweep/method/SUPPLY-CHAIN-AND-RELEASE.md` | `SUPPLY-CHAIN-AND-RELEASE.md` | `81a9548ba685b0393ecb3aadfb9a50160c6e17ed39eefb1098d252f42a99d0a7` |
| `skills/security-sweep/method/WEB-PROTOCOL-AND-AUTH.md` | `WEB-PROTOCOL-AND-AUTH.md` | `59d6af76ff6055f8cd25f915f6cf8058a9b31aa2c6d3c4d5402188dac0e2345a` |
| `skills/security-sweep/method/attack-classes.cjs` | `attack-classes.cjs` | `554f5222b43f1bbb61dea86839977980f07cf08408cd8963eab6d80b7c9e311a` |
| `skills/security-sweep/method/deps/parsers.cjs` | `deps/parsers.cjs` | `b714c5e48254a6db8e82f7a0f41362c479eb7b80510b30e2da5c4d608a4ec983` |
| `skills/security-sweep/method/diff-review/build-packet.cjs` | `diff-review/build-packet.cjs` | `762a3d52705a54629166dd8e6cec11e29fb5b66abb4a799adc8d2a940dbf454b` |
| `skills/security-sweep/method/diff-review/gate.cjs` | `diff-review/gate.cjs` | `4f5b4aafa480c84c91e77a50f395c25280b6dcde9e861f871ffd40c0fecbbca6` |
| `skills/security-sweep/method/diff-review/instructions.md` | `diff-review/instructions.md` | `db7ee64271e3c92ebbe25ac10ecd9456e394b3e9513558d8341b5b8700fed18b` |
| `skills/security-sweep/method/diff-review/verify.md` | `diff-review/verify.md` | `7036f4e3def1fbfe12ffd787f4ebc3bd694514480073719eebbaec864bbaef2f` |
| `skills/security-sweep/method/framework-defaults.cjs` | `framework-defaults.cjs` | `ddcf71422005095c78761b6c0cecf99d1817856775db467760d79d4189de35af` |
| `skills/security-sweep/method/org-context.cjs` | `org-context.cjs` | `b2b6fdc57d846a1fd1f2366111d5e8a725e254159fc11a0d4b340cf66b1e156e` |
| `skills/security-sweep/method/prompt-parts.md` | `prompt-parts.md` | `71905646d8865982a01d92ce33f7bd6e1b4fdda2f429823caa40d1cffb6ad800` |
| `skills/security-sweep/method/unit-review/candidate-rules.md` | `unit-review/candidate-rules.md` | `6b3a184c90a33a05466c8cd1fb329e83ba717e2d1057dee2a29f60768f521b21` |
| `skills/security-sweep/method/unit-review/chain.md` | `unit-review/chain.md` | `56775dda67a513bc6d609f108d3f0ef1201f57c7a4b62274b0af1f6777c5c574` |
| `skills/security-sweep/method/unit-review/cross-unit.cjs` | `unit-review/cross-unit.cjs` | `3262d287d01a6397840c3d8d4eb2dcd5ee858125877f0ccc507855d5075c5809` |
| `skills/security-sweep/method/unit-review/cross-unit.md` | `unit-review/cross-unit.md` | `baf941b9f079a79408f2320e8487969c27011d41f152df987475e31200625e5f` |
| `skills/security-sweep/method/unit-review/dep-parser.md` | `unit-review/dep-parser.md` | `0fe70bb461fb95ec2f34f13e625db4085d6b4af153d4d93fc649dd0f0fd41c02` |
| `skills/security-sweep/method/unit-review/entry-group.md` | `unit-review/entry-group.md` | `0041401522764a93c19f369cea00540829df946fec38a50f21263b22c26e9c83` |
| `skills/security-sweep/method/unit-review/entry-inventory.md` | `unit-review/entry-inventory.md` | `3701c74d9263304e0497e51ca14bd534adc0fd26b8cbfce419f509fc57759ce9` |
| `skills/security-sweep/method/unit-review/final-report.cjs` | `unit-review/final-report.cjs` | `b3bf288ac95006c7383da5f4abb5ef8fc3c8e8701d4632a03c63dadffa4e76d1` |
| `skills/security-sweep/method/unit-review/instructions.md` | `unit-review/instructions.md` | `394f9c4828d6c7f1b074663b58ec6bb1c9d05df274c9efa5f78dc116aaadfa7c` |
| `skills/security-sweep/method/unit-review/lifecycle-flow.md` | `unit-review/lifecycle-flow.md` | `44303b65acc666fe09d0a1eb3259dd38f068e869646177041c5a4bd166b3947a` |
| `skills/security-sweep/method/unit-review/lifecycle-inventory.md` | `unit-review/lifecycle-inventory.md` | `7e5297a99f96313dd31e1cb47d3b5b31ae48ed69ca0a1d893bdc18ba8cff4183` |
| `skills/security-sweep/method/unit-review/merge-units.cjs` | `unit-review/merge-units.cjs` | `a0b4675f635d37471ab86d80c73fcc5ab27dbf51a91ea68de91d7fd44a911bd1` |
| `skills/security-sweep/method/unit-review/plan-units.cjs` | `unit-review/plan-units.cjs` | `417415b8713f08f237897fafbf165aecf07df60ee1f5905fdaef1b77616e2146` |
| `skills/security-sweep/method/unit-review/variant.md` | `unit-review/variant.md` | `4810f5d45e6168dc23dea54c41e3c9ce8b5acd3ca1d7f87d3fac233a0e0a73b6` |
| `skills/security-sweep/method/unit-review/verify.md` | `unit-review/verify.md` | `3ae3b45587b6d9afe5ba2d5eee6afd7a919b5af56a8da76aafd825d0a84dfb0e` |

## Re-syncing

This upstream is not a Claude Code plugin, so `scripts/check-upstream.mjs` cannot find it. To move the pin,
clone the upstream into an empty scratch directory and check out the new commit. Then regenerate the skill
from outside the clone, keeping the frontmatter and the header above the body:

```bash
node -e 'const p=process.argv[1]; const m=require(p+"/diff-review/build-packet.cjs").hostMethod(); const r=require(p+"/attack-classes.cjs").reviewerSection(); process.stdout.write((m+"\n\n"+r).split("{{BUDGET}}").join("40")+"\n")' <clone>/skills/security-audit
```

For the method tree, copy each file under `## Pinned files` from `<clone>/skills/security-audit/<Upstream>` to its
path byte for byte (no header, no line-ending change), and add a row for any file a sweep script now loads or
reads. Then move the commit in the header, in this ledger and in `THIRD-PARTY-NOTICES.md`, and every sha256
above, all in one reviewed change. `security-method.test.mjs` fails until every pin matches.
