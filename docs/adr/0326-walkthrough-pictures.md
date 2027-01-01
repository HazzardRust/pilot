---
status: proposed
date: 2026-12-30
tags: [deck, walkthrough, security, headless, media]
supersedes: []
superseded_by: []
paths: [deck/picture-run.mjs, deck/pictures-route.mjs, deck/headless-start.mjs, deck/items-pass.mjs, skills/pilot-walkthrough/pictures.md]
---
# A walkthrough's screenshots come from the waiting testing agent, else a helper that holds only a browser

We decided that "Get screenshots for me" goes to the testing agent waiting on that walkthrough, and, when none is, starts a
short-lived Claude process whose only tools are a browser's. On both routes the deck writes the pictures on the thread. The steps were written by an agent, so for the helper nothing they say may
widen what it can reach.

The helper's limits are the start's, not the brief's. The browser has a profile of its own with no sign-ins, and its own flag
allows one origin: the scheme, host and port of the walkthrough's page on this computer. A press is refused, on both routes, when that
page is the user's own deck, because a browser there could press Sign off for them. The helper has no shell, no file
tool and no deck tool. It saves one picture a step in its run's folder and ends with one line a step. The deck reads only
those, and posts them as its own quiet lines, so they never read as the user's words or as the owner's answer, and they
sign nothing.

The testing agent has none of those limits. It holds a shell and an open browser, so the one page, the steps to leave and
the user's deck are instructions to it and nothing enforces them. The user chose it knowing that. It is woken by a deck line
addressed to it, which never reads as the user's words, and a late answer is refused, so two agents never both post.

A pass on the deck is now recorded on the user's reply, so the line under it can say who took it and who it went to.

We rejected a fresh helper on every press, the design's first default, which the user overrode; giving the helper
`deck_reply`, which needs an exception to who may write where; and helper limits written only in its brief.

**Consequences**: each press uses some Claude usage, probably more through the testing agent, which re-reads its whole context at every
click (an estimate, not measured). A step that needs another program, a command or a sign-in gets a
reason, not a picture. No check can see what a picture shows: a local page whose own server reads real data can still
show it, and only the agent's look and the user's stand in the way.
