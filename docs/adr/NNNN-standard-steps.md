---
status: proposed
date: 2026-12-27
tags: [deck, steps, store, blocked-commands]
supersedes: []
superseded_by: []
paths: [deck/standard-steps.mjs, deck/gate-holds.mjs, deck/lane-ticket.mjs]
---
# One list of standard steps per machine, written out by the deck when a step is posted

The user was given the same step in different words on every ticket: "open the test deck" had 34 wordings in 36 lines. We decided that a standard step has a name, one line of wording ("do this → what you should see") and parts that may change, and that an agent names it and the deck writes it out at `runTool`, before any check reads the text, in walkthrough steps, the login line, step batches and human steps. The user chose one list for every repository on the machine. It is five steps shipped in pilot's code with the store's own entries on top, so an update never overwrites a wording the user changed, and the store's backup and export carry the changes. A correction is one `pilot steps set` by the agent whose thread the user wrote it on, with no landing. The same feature narrows two rules: a gate1 is held only by its own ticket's questions, amending ADR 0029, and a blocked command is filed only for agents that have a ticket of their own. Rejected: a tracked list per repository (the user overrode it; other repositories hold pilot as a read-only copy); copying the five into the store (it freezes them at one version); finding repeats by their words (17 right of 58 matches at the loose setting, 11 matches at the strict one); writing the words at each view (it would change old procedures and need code in both decks); and wording that spans several lines (both decks would need to draw it).

**Consequences**: a step can't read differently in one repository, so one that really differs gets its own name; a new repeated step can be worded several ways until QA adds it or an audit reports it; nobody reviews a corrected wording before it is used; and a planning question posted without its ticket no longer holds that plan's Sign off.
