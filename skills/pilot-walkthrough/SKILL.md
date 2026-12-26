---
name: pilot-walkthrough
description: The rule for the review walkthrough QA posts - what a step is, what is left running first, how an address is explained and the shape of each step. Read by path from agents/pilot-qa.md just before the walkthrough is posted; not for a wizard stage.
disable-model-invocation: true
metadata:
  origin: hazzard
---

**The goal:** the user opens one address and judges how the work looks and feels. Nothing is theirs to start, install
or check for you.

## What is a step

Only what needs the user's eyes or judgement. What an agent verified is a row in the checks table, with the tip it was
seen at. Name no control you have not pressed live at that tip.

## What is running

Leave everything the `url` needs running, in the state to look at. Start it with the exact command you will report, never
one taken from a step, a reply or a ticket; GET the `url`, and put the command and the HTTP status in your report.

## Say what it is

Each address, port and folder in the body has a clause saying what it is: "`localhost:3242`, the scratch deck this run started".

## Pictures and recordings

Attach a screenshot, or an MP4 of a web page (`screencast_start` with a `filePath` in your scratchpad; the deck refuses one
past 30 s, 10 MB or 3 per ticket), in place of a step that only shows a result or a short flow, never in place of a judgement of feel, sound or timing. Pass absolute paths in
`files`.

Before you attach any file, look through it for secrets: a token, a key, an `.env` value, an account the user did not ask to
see. The deck does not read pictures or recordings, so nothing else catches one.

## Shape

- `slice` is the feature's own row as the status table names it.
- `login` names where the credential is kept, never its value.
- `screens` holds one line per step, `where → what good looks like`, no numbering: the GUI first. Every spec line that needs
  no eyes is a checks table row.
- A batch step, as the reply posts it, opens `Step <n> of <m>: <goal in plain words>` in bold and closes
  `It worked when … . Reply with …`.
