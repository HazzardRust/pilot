# Vertical execution: the slice loop and its gates

How an agreed design becomes merged code, under the pilot
(`${CLAUDE_PLUGIN_ROOT}/agents/pilot.md`) or in any change that spans more than one
slice. Another plugin's pipeline is superseded by this.

## 1. Grill before designing

Run the `grilling` skill before planning anything above trivial: the spec first, as numbered behaviours each with its
evidence, then the design, until no open decision would change the plan. Record the
structural decisions it locks as ADRs under `docs/adr/`, without being asked.

## 2. One layer, split only for a reason

A plan is one layer, built whole by one agent, unless `vertical-slicing` gives a
reason to split it. "Slice" here covers both.

```
for each slice in the DAG (blockers first):
    build  ->  show each behaviour  ->  PHASE GATE  ->  fresh-context review
```

A slice waits for its blockers' gates. Its riskiest connection is
proved early on real data. `test-design` says when to write a
test, over a coverage target in a language's rules.
One that outgrows its agent is **finished by a fresh one on the same branch**.

## 3. The phase gate

A slice is finished when each behaviour has the evidence its slice names, and a bug
fix a test that **failed before the fix and passes after**; the
project's own type check, lint, full suite and build are green; the slice's own
verification command has been run **and its output read**; and anything with a
surface someone uses has been run for real where it is meant to run, and what it
makes looked at, not inferred.

Gates are never batched: one gate over three slices hides which one broke.

## 4. The reviewer must not be the author

Review runs in a **fresh context**, on two axes: standards and spec. One reviewer
per slice, matched to its language, plus a second only when the slice touches auth,
user input, or SQL. Under the pilot the fundamentalist and the bug finder review
the whole feature once, after the last slice is integrated.

## The two human gates

**Gate 1** is before implementation: the user signs off the design agreement and the
slice DAG together, because a ticket list without its reasoning is the wrong
artefact. A small job (`pilot-small`)
goes straight to Gate 2.
**Gate 2** is before the feature PR lands on your pilot branch: the user has worked
through the QA agent's step-by-step procedure on the whole feature, running where it
is meant to run, and pressed Sign off, and only then does the feature land. Every
ticket has one. A self-right is not a ticket: it lands on the pilot branch with no
Sign off, inside its bar, green in CI and read by a second agent; main still changes
only by the main PR. Only the user merges that one, your pilot branch → main.
The procedure covers whatever the feature is: a GUI first, then pictures, video,
audio, plots, games, documents, a CLI, a config applied to a cluster, a
binary, a notebook. A slice is a pushed branch, integrated as one
`feat(<slug>): S<n> <title>` commit with `Reviewed-by:` lines, never a PR.
An agent never passes either gate.

Trivial work is implement, review, commit; say that
grilling is skipped.
