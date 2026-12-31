---
status: proposed
date: 2026-12-31
tags: [deck, security, windows, rune, process]
supersedes: []
superseded_by: []
paths: [deck/run-host.mjs, deck/run-host.ps1, deck/run-programs.mjs, deck/run-host-posix.mjs, deck/run-post.mjs, deck/run-command.mjs, deck/run-route.mjs, hooks/run-guard.js]
---
# The deck runs a suggested command only on the user's press, inside a group that ends with it

We decided that an agent can post a command it can't run itself, and that the deck runs it when the user presses Run in
the web deck or Rune, and never otherwise. No reply, default, close or tool starts one. The press carries a fingerprint
of the command, program path, arguments, folder and rights mark as drawn, and one that differs from the stored card is refused.

The agent names any program, and the card draws its full path and arguments. A list of allowed terminals would protect
nothing, since a shell's text can already start any program.

A small host starts every command. On Windows it puts itself in a job that ends when it does; on macOS and Linux it leads
a process group and ends that. It talks to the deck over one
pipe, and ends when that pipe closes. Stop, a dead deck and a finished command therefore all end everything the command
started, orphans included. The deck's older `killStart` missed a program started by `cmd /c start /b`. If neither can
be made, the command does not start.

A command marked as needing administrator rights starts the same host through Windows' own prompt, once per command.
The host takes its text from its start arguments only, reads no file, and treats anything it receives as the order to
end. No service or task keeps rights between commands.

The guard is the deck's key, its own Origin, and a hook that refuses an agent's call that goes for either. A program running as the user that reads the key can fake a press; the
user chose this over a confirmation outside the page. For a marked command only Windows' prompt then stands in the way.

We rejected a new item kind, since a question that takes no default already behaves as needed; live output, which has to
be checked for credentials in pieces; and starting the terminal through Windows' prompt with no host, which leaves the
deck no safe output and no Stop.

**Consequences**: a command can't leave a server or an app running. Nobody can type into one, so a question it asks gets
an empty answer, which can mean yes. A start on Windows costs about 3 seconds. The deck can't see a program that Windows starts
on the command's behalf, or one that leaves the group on macOS and Linux, and the card says so. Administrator rights are
asked for on Windows only.
