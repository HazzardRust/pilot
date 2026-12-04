# process-records: design notes

- 2026-12-03 probe, Git Bash: `node -e "<listen 47312>" & p=$!` → MSYS 151345; `/proc/$p/winpid` 23628 was
  `bash.exe` (parent of the listener); `node.exe` 5372 reported itself as `process.pid` and
  `Get-NetTCPConnection -LocalPort 47312 -State Listen` named 5372. An earlier probe's winpid was node itself, so
  winpid depends on whether bash forks a wrapper: not advice (L3).
- `deck/procs.mjs` reads Win32_Process only; there is no port column, so lookup by port is the TCP table (L2).
- No crew definition writes `qa` refs today; 1 of 173 run.json carries them. Hence A1's relay.
- Merge thread itm_c38db144fdfb: none merged. itm_fc202cf9174b's pin-history files (`measure-prompt.test.mjs`,
  `qa-preview.test.mjs`) are raised by S2/S3, a small rebase for whichever lands second.
