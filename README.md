Pilot takes a software feature from an idea to a reviewed, working change, and asks you only for the decisions that are yours.

> **Alpha.** It works end to end and is used daily, but only on Windows 11 so far; CI also covers macOS and Ubuntu.
> Expect rough edges in the interface and high CPU use at times. It is built for Claude Code on a Max plan and for
> features that take hours, not for one-line fixes or large agent swarms.

# Pilot Deck Claude Code

Pilot is a Claude Code plugin. You talk to one agent, the **pilot**. It works out the plan with you, then directs a crew
of agents that design, build, review and test the feature while you do something else.

- **One inbox.** Every question, plan and sign-off waits as a thread on the **deck**, a local app, and your reply reaches the agent that asked.
- **Two sign-offs.** You approve the plan at **Gate 1** and the working feature at **Gate 2**; in between, the crew needs nothing from you.
- **Your depth.** You choose how much you are asked, every question comes with a recommended answer, and **Teach me** explains any of them.

![The deck's browser page: tickets on the left, open Gate 1 and Gate 2 threads on the right](docs/images/deck.png)

Contents: [Install](#install) · [Use](#use) · [Your part](#your-part) · [How it fits together](#how-it-fits-together) · [Features](#features) · [Principles](#principles) · [Layout](#layout) · [Built on](#built-on) · [Licence](#licence)

## Install

You need Claude Code, Node 22.8 or later, git, and `gh` signed in (or `glab` for GitLab; plain git with no host works too).

Open Claude Code anywhere and paste this in. Claude does the rest, and asks before it changes anything of yours:

```text
Install the pilot plugin on this machine and set it up for me.

Run these two, in this order:

    claude plugin marketplace add HazzardRust/pilot
    claude plugin install pilot@pilot

Then find the plugin's directory with `claude plugin list --json` (the entry
whose id is pilot@pilot), read docs/INSTALL.md inside it, and do exactly what it
says, in order, through to the verification at the end.

Ask me the questions it tells you to ask, one at a time, and wait for my answers.
Overwrite nothing I already have, and end with its table of what changed and
what you left alone.
```

[`docs/INSTALL.md`](docs/INSTALL.md) lists every file the install touches. By default a plain `claude` session stays as
it was: only `pilot start` loads the pilot. `pilot reach` changes that.

- **Update** with `pilot update`. If it says a session is open, run `pilot stop` first: it closes your idle pilot sessions and the deck. It leaves the session you run it in, any session with work in progress (`--force` closes those too), and the deck while a landing or one of its agents runs. **Remove** with `pilot uninstall`, which lists what it would do; add `--yes` to do it.
- **Check** the machine with `pilot doctor`. It names what is missing and how to fix it.
- **See** who reviews which language with `pilot reviewers`.
- **See** how pilot installs and tests a repository with `pilot tools`, typed there. It runs none of it.
- **Permissions.** If auto mode keeps refusing the crew in a repository you trust, type `pilot bypass on` in a terminal
  there. Its runs then start with permissions bypassed: your deny and ask rules still bind, but nothing else checks what
  the crew runs. Only you can turn it on; `pilot bypass off` reverts it.
- **On a Mac**, keep repositories out of `~/Desktop`, `~/Documents`, `~/Downloads` and iCloud Drive, or give your terminal
  Full Disk Access in System Settings > Privacy & Security.

## Use

In the repository you want to work on:

```bash
pilot start
```

A pilot session opens in a new window. Tell it what you want: a feature, a bug, or a path to a spec. From then on,
everything that needs you is on the deck.

Each piece of work is a **ticket**, and its colour says whether it needs you:

| Ticket | What is happening | You |
| --- | --- | --- |
| Red | planning: questions, then the plan | answer, then sign Gate 1 |
| Yellow | building and reviewing | are free to leave |
| Green | testing the finished feature | try it, then sign Gate 2 |

One ticket can be in each colour at once, so you can plan the next feature while the last one is built.

A signed feature lands on your own branch, `<login>-pilot`. One open pull request carries that branch to main, and you
merge it when you like.

`pilot deck` opens the deck by itself. It is a native window where a build exists (Windows x64, macOS on Apple silicon,
Linux x64) and otherwise a page at <http://127.0.0.1:4321>. The first run downloads that build from this repository's
releases and runs it only if its hash matches the one in the plugin.

The deck listens on your machine only and keeps its state in `~/.claude/pilot/`. That includes local logs of token
counts, which `pilot logging off` stops. Each run's plan and record stay there too, never in your repository;
`pilot plan dir <slug>` prints a run's folder.

Commands, branch settings, using a second device, and slow tests on Windows are in [`docs/OPERATING.md`](docs/OPERATING.md).

## Your part

Three steps stay yours through a run:

- **The plan.** You answer the questions that shape it and sign it at Gate 1, before anything is built.
- **The result.** You follow a short walkthrough of the running feature and sign it at Gate 2, before it lands.
- **The merge to main.** Agents review the code, but the pilot never merges to main; that pull request is yours to read and merge.

## How it fits together

The crew is a chain of command. The pilot holds the big picture, the co-pilot directs one ticket, each role agent owns one
step, and helpers answer one question each. The flow is the same for any stack; only the checks and the reviewer's
language change.

A typical run:

1. You describe the work to `pilot:pilot`, and it asks how deep to go: functionality, technical detail too, or no questions.
2. **The grilling** puts each decision to you with a recommended answer.
3. `pilot:pilot-architect` writes the plan as one layer, a whole piece one agent builds. It splits the work only for a stated reason, such as size.
4. You sign **Gate 1**, and the ticket queues to be built.
5. `pilot:pilot-co-pilot` takes the ticket and starts each part as soon as the ones it depends on are in.
6. `pilot:pilot-implementer` builds one part in its own worktree, tests it, and has a fresh agent review it.
7. `pilot:pilot-fundamentalist` reviews the whole feature's design, beside a bug finder and, when the change calls for it, a security reviewer.
8. `pilot:pilot-qa` runs the finished feature, fixes what the reviews found, and gives you a walkthrough.
9. You sign **Gate 2**, and the feature lands on your pilot branch.

```mermaid
---
config:
  flowchart:
    wrappingWidth: 160
---
flowchart TD
  user(["you"])
  pilot["pilot:pilot"]
  explorer["pilot:pilot-explorer"]
  teacher["pilot:pilot-teacher"]
  grilling(["the grilling: your decisions, one question each"])
  architect["pilot:pilot-architect"]
  gate1(["Gate 1: you sign the plan"])
  coPilot["pilot:pilot-co-pilot"]
  implementer["pilot:pilot-implementer"]
  helpers["`slice reviewers and helpers
    pilot:typescript-reviewer
    pilot:react-reviewer
    pilot:python-reviewer
    pilot:go-reviewer
    pilot:rust-reviewer
    pilot:cpp-reviewer
    pilot:database-reviewer
    pilot:language-reviewer
    pilot:build-error-resolver
    pilot:react-build-resolver
    pilot:code-explorer
    pilot:docs-lookup`"]
  feat["the feature branch"]
  fundamentalist["pilot:pilot-fundamentalist"]
  evidence["pilot:pilot-evidence-runner"]
  sweep["`feature reviewers
    pilot:bug-finder
    pilot:security-reviewer`"]
  qa["pilot:pilot-qa"]
  gate2(["Gate 2: you sign off the finished feature"])
  lander["pilot:pilot-lander"]
  branch["your pilot branch"]
  main(["main: you merge the release pull request"])

  analyst["pilot:pilot-problem-analyst"]
  opportunist["pilot:pilot-opportunity-analyst"]
  righter["pilot:pilot-self-righter"]
  rightReader["pilot:pilot-self-right-reader"]
  auditor["pilot:pilot-auditor"]
  sweeper["`on request: a security sweep
    pilot:security-sweeper
    pilot:sweep-reviewer`"]
  tickets(["proposed tickets: you say yes to the ones you want"])

  user -->|"a feature, a bug or a question"| pilot
  pilot <-->|"a question about the code; back: an answer with evidence"| explorer
  pilot -->|"a decision you asked to be taught"| teacher
  pilot -->|"the draft spec"| grilling
  grilling -->|"your answers"| architect
  architect -->|"the plan"| gate1
  gate1 -->|"the signed plan"| coPilot
  coPilot -->|"one layer or slice"| implementer
  implementer <-->|"the change; back: a review"| helpers
  implementer -->|"the reviewed work, merged by the co-pilot"| feat
  feat -->|"the whole feature, once"| fundamentalist
  feat -->|"the same diff"| sweep
  fundamentalist <-->|"changed lines; back: measurements"| evidence
  fundamentalist -->|"design findings the co-pilot kept"| qa
  sweep -->|"defects the co-pilot kept"| qa
  qa -->|"a walkthrough, with fixes for what you find"| gate2
  gate2 -->|"your sign-off"| lander
  lander -->|"the feature, with any conflict resolved"| branch
  branch -->|"one open pull request"| main

  pilot -->|"a problem with no known cause"| analyst
  analyst -->|"a proven cause with a small fix"| righter
  righter -->|"the fix"| rightReader
  rightReader -->|"a passed fix, once CI is green"| branch
  analyst -->|"a proven cause too big for a small fix"| opportunist
  opportunist -->|"ranked options"| tickets
  pilot -->|"your yes to an audit"| auditor
  auditor -->|"what slows agents here, ranked"| tickets
  tickets -->|"new work, queued"| pilot
  user -->|"a sweep of the whole repository"| sweeper
```

## Features

**Planning**

- **Grilling levels**: be asked about what the feature does, about the technical detail too, or not at all.
- **Teach me**: a press on any question or sign-off opens a lesson on that one decision.
- **Edge cases up front**: every plan lists the cases that could go wrong and what should happen in each.

**Building**

- **Built in layers**: one agent builds a whole piece and shows its first behaviour on real data before the rest; a plan is split only for a stated reason.
- **Three lanes**: one ticket plans, one builds and one concludes at the same time.
- **Layered review**: a language reviewer reads every slice; design, bug and security reviewers read the whole feature.
- **Models by role**: Opus for judgement, Sonnet for routine work, Haiku for fixed checks, with a cap on live agents.

**While you are away**

- **No stalls**: a refused permission or an unanswered question that blocks its ticket sets it aside, and the next ticket starts.
- **Hand-offs**: a session whose context fills passes the run to a fresh one, and a crashed run resumes from its record.
- **Small breaks fix themselves**: red CI on your pilot branch can be fixed without a sign-off, but only by a small change that a second agent and CI have passed.
- **Keep awake**: the deck asks your computer not to sleep while work is in flight.

**On the deck**

- **Live status**: a graph of the slices, the agents at work, and the next thing each ticket needs from you.
- **Usage**: how close the context is to a hand-off, and how much of your five-hour and weekly limits is gone.
- **Closing reports**: each run ends with what was built, any step left to you, and what cost the agents time.

**On request**

- **Problem analysis**: a bug with no known cause is reproduced and its cause proved before any fix is proposed.
- **Audit**: `/pilot:audit` measures what slows agents in your repository; the pilot also offers it every 20 hand-offs.
- **Security sweep**: `/pilot:security-sweep` reviews a whole repository and writes one report outside it.

## Principles

1. **Close the intent gap.** Questions carry your intent to the crew; the walkthrough and Teach me carry theirs back to you.
2. **You should understand what you sign.** Neither gate passes without your press, and no agent can press for you.
3. **Evidence over claims.** Each behaviour in the plan names what will prove it, and no agent reviews its own code.
4. **Spend tokens and attention on purpose.** Repeated work becomes a script, and each role gets the model its job needs.
5. **Keep a long memory.** Runs are recorded and their decisions become ADRs, so a fresh session can carry on.
6. **Improve from use.** Agents report what slowed them down, and you choose which fixes become tickets.

## Layout

Start with [`docs/architecture.md`](docs/architecture.md) for how the parts connect and [`GLOSSARY.md`](GLOSSARY.md) for the words.

| Path | What it is |
| --- | --- |
| `.claude-plugin/` | the plugin manifest and marketplace entry |
| `agents/` | the pilot, its crew, and the reviewers and helpers they call |
| `bin/` | the `pilot` command and its launcher |
| `deck/` | the deck: server, store, browser page and native window; [`deck/README.md`](deck/README.md) maps it |
| `docs/` | install and operating guides and the [decision records](docs/adr/README.md) |
| `docs/design/` | the plans of older features; a new run's plan stays on your machine, in the folder `pilot plan dir <slug>` prints |
| `fixtures/` | sample repositories with planted problems, used to test the audit |
| `hooks/` | the Claude Code hooks the plugin registers |
| `rules/` | the crew's working rules and the language rules |
| `scripts/` | install steps, landing and test tooling, and repository checks |
| `skills/` | the methods the crew follows |
| `vendor/` | the parts `VENDOR.md` is assembled from |

## Built on

Pilot builds on the practices of [Matt Pocock](https://github.com/mattpocock) and
[Affaan Mustafa](https://github.com/affaan-m), and includes adapted copies of:

- methodology skills from [Matt Pocock's skills](https://github.com/mattpocock/mattpocock-skills) (MIT);
- agents, skills, a hook and the language rules from [ECC](https://github.com/affaan-m/ECC) by Affaan Mustafa (MIT);
- the design review checklist from [claude-code-workflows](https://github.com/OneRedOak/claude-code-workflows) by Patrick Ellis (MIT);
- the review method from Anthropic's [code-review plugin](https://github.com/anthropics/claude-plugins-official) (Apache-2.0);
- security review material from Anthropic's [claude-code-security-review](https://github.com/anthropics/claude-code-security-review) (MIT) and Cloudflare's [security-audit-skill](https://github.com/cloudflare/security-audit-skill) (MIT).

The full notices are in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md), and [`VENDOR.md`](VENDOR.md) records what was
taken and changed. The browser tool, `chrome-devtools-mcp` (Apache-2.0), is fetched at a pinned version, not copied.

## Licence

MIT. See [LICENSE](LICENSE).
