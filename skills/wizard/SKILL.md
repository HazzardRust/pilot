---
name: wizard
description: Walk a human through steps only they can perform, one deck item at a time. Use when provisioning infrastructure, setting up credentials or CI secrets, walking an unfamiliar third-party dashboard, or running a one-off migration or cutover. Don't invoke this for steps the agent can perform itself.
---
<!-- provenance
upstream: mattpocock-skills 1.2.3 - skills/engineering/wizard/SKILL.md
copyright: Copyright (c) 2026 Matt Pocock
licence: MIT - see THIRD-PARTY-NOTICES.md
adapted: rewritten as a goal and its limits; a stage is a deck walkthrough item instead of a terminal prompt, waited on and resolved on the deck's own tools; the interactive bash template is dropped
ledger: vendor/methodology.md
-->

# Wizard

**The goal:** a person who has never seen the procedure finishes it, one deck item at a time, and you have checked
that each step took effect.

## Secrets never go through the deck

Never ask for a secret's value. Give the command the human runs themselves (`gh secret set STRIPE_SECRET_KEY`, or the line
to add to an ignored `.env.local`), ask only for confirmation, and check the effect: `gh secret list` shows the name,
`git check-ignore .env.local` agrees. Public values come back in the reply, and you write them where they belong.

## Process

### 1. Scope the procedure

Find every manual step, and for each value where it comes from, where it goes and whether it is secret. Read the
repository first. Post the ordered stages as one `question` and wait for the answer. Never invent a step: where you do not
know the current screen or command, check the docs or say so.

### 3. Run the stages, one item at a time

Post a walkthrough's stage, wait, check its effect, `mcp__plugin_pilot_deck__deck_resolve` it with what it produced, then
post the next. Correct a reply that cannot be right in the same thread. Each is one `mcp__plugin_pilot_deck__deck_post`:

- `kind`: `walkthrough`
- `title`: `Stage n/N - <what this stage achieves>`
- `url`: where the step happens
- `dir` and `shell`: for a command, the folder and the shell it runs in; one shell per stage
- `body`: the numbered clicks, then exactly what to reply with. Every command goes in a fenced block tagged with its shell.

An irreversible step says so and is a stage alone, its reply a confirmation.

### A command stage

1. **Title**: one bold line, `Step <n> of <m>: <goal in plain words>`.
2. **Block**: one fenced block tagged with its shell, only `cd <absolute dir>` and the command.
3. **While it runs**: a few bullets on what they will see, an expected error named with its reason.
4. **It worked when**: `It worked when <the sign they see>. Reply with <what to send back>.`

Illustration only:

````markdown
**Step 4 of 7: copy the data to Neon**

```powershell
cd D:\work\app
.\scripts\copy.ps1 -Branch main
```

- It asks you to confirm. Type `main`.

It worked when its last line says `0 tables differ`. Reply with that line.
````

### 4. Hand off

Close with a `signoff` item: what was set, what the human set, and what is left undone.
