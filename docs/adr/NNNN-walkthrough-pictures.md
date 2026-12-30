---
status: proposed
date: 2026-12-30
tags: [deck, walkthrough, security, headless, media]
supersedes: []
superseded_by: []
paths: [deck/picture-run.mjs, deck/pictures-route.mjs, deck/headless-start.mjs, deck/items-pass.mjs]
---
# A walkthrough's screenshots come from a helper that holds only a browser

We decided that "Get screenshots for me" starts a short-lived Claude process whose only tools are a browser's, and that
the deck, not the helper, writes on the thread. The steps it follows were written by an agent, so nothing they say may
widen what it can reach.

The limits are the start's, not the brief's. The browser has a profile of its own with no sign-ins, and its own flag
allows one origin: the scheme, host and port of the walkthrough's page on this computer. A start is refused when that
page is the user's own deck, because a browser there could press Sign off for them. The helper has no shell, no file
tool and no deck tool. It saves one picture a step in its run's folder and ends with one line a step. The deck reads only
those, and posts them as its own quiet lines, so they never read as the user's words or as the owner's answer, and they
sign nothing.

A pass on the deck is now recorded on the user's reply, so the line under it can say who took it and who it went to.

We rejected handing the job to a waiting QA agent, which has a shell and can change files; giving the helper
`deck_reply`, which needs an exception to who may write where; and limits written only in the brief.

**Consequences**: each press uses some Claude usage. A step that needs another program, a command or a sign-in gets a
reason, not a picture. No check can see what a picture shows: a local page whose own server reads real data can still
show it, and only the helper's look and the user's stand in the way.
