---
name: pilot-walkthrough
description: The rule for a review walkthrough, the one QA posts and the one the pilot posts on the short path - what a step is, what is left running first, how an address is explained and the shape of each step. Read by path from agents/pilot-qa.md and skills/pilot-concluding/SKILL.md just before the walkthrough is posted; not for a wizard stage.
disable-model-invocation: true
metadata:
  origin: hazzard
---

A review walkthrough asks the user to look at built work. Whoever posts it, QA or the pilot on the short path, follows this rule, so the user is never handed a server to start or a check an agent already made.

## What is a step

A step is only what needs the user's eyes or judgement: how a screen, a picture, a plot, a sound or a CLI's output looks and feels. A behaviour an agent verified (by the gate, a read-only pass, a live probe) goes in the checks table as verified, with the tip it was seen at, never as a step. No step holds a command, a script or an env line, and none names a control you have not pressed live at that tip.

## What is running

Before posting, stand up everything the `url` needs and leave it running, already in the state to look at. Run the exact command you name, the one you start that environment with and never one taken from a step, a reply or a ticket, then GET the `url` that environment serves, and only that, and read its status. Quote that command and the HTTP status in your report. No step asks the user to start, build, install or open anything.

## Say what it is

The body names each address, port and dir the user meets, `localhost:3242` or `C:/work/app`, with a clause saying what it is: "the scratch deck this run started", "the feature's worktree". An address with no clause is refused by the deck when it is the `url`, and is a question to the user wherever it is.

## Pictures and recordings

A file you attach can save the user a step; it never saves them a judgement.

- A screenshot replaces a step whose only job is to show a static result: a screen in its finished state, a plot, a CLI's output. Take it at the tip the checks table names; a Rune window comes from its `--snap`.
- A recording replaces a step that shows a short flow: a click through two or three screens, a page that changes as it loads. It is an MP4 of a web page only, from chrome-devtools' screencast, which needs ffmpeg on the machine; without ffmpeg, a screenshot or a step. Give `screencast_start` a `filePath` in your scratchpad, since its default temp folder cannot be attached. The deck holds an agent recording to 30 s, 10 MB and 3 per ticket, and refuses one past any of them.
- Neither replaces a step that asks for the user's judgement of feel, sound or timing: how a drag feels, how audio sounds, whether an animation is too slow. That stays a step, and a file beside it is context, not the answer.
- Attach them with `files` on the walkthrough post, so they stay on the Gate 2 thread: absolute paths in your worktree or scratchpad.
- Before you capture, clear the screen of secrets: no token, key, `.env` value, URL-bar token or signed-in account the user did not ask to see. Crop or retake a screenshot, retake a recording, rather than post one. Read any file you attach for the same before you attach it: the deck refuses secret-sounding names and text files that hold a credential, but never reads a picture or a recording.
- A text file the user would read is attached whole; you read a big one by range (`offset`, `limit`), never whole into your context.

## Shape

- `slice` is set, to the feature's own row as the status table names it, so the deck checks the walkthrough as a review one.
- `login` names where the credential is, a file or a vault entry, never its value; the deck shows it.
- `screens` are a few pushes on where to look, for the user to judge how it feels, not a script. Each step is one line, `where → what good looks like`, with no numbering or label and nothing else on the line: a GUI first, then a picture, a plot, audio, a CLI, a binary.
- The steps are at most the spec lines that need eyes; every other spec line is a checks-table row.
- A batch step, as the reply posts it, opens with a bold `Step <n> of <m>: <goal in plain words>` and closes with one line: `It worked when … . Reply with …`.
