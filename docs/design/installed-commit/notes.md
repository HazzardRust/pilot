# installed-commit design notes

- `claude plugin update` compares versions only: a new commit at the same version is "already at the latest version" (2.1.355). Uninstall then install is what changes the code.
- To repeat that probe without a network: a scratch `CLAUDE_CONFIG_DIR`, and git's `url.<file repo>.insteadOf` set through `GIT_CONFIG_COUNT`, because `marketplace add` refuses a `file://` address.
- The marketplace clone's HEAD is not the installed commit: it moves on every marketplace update.
- A plugin's `.orphaned_at` (epoch ms) in the cache dates the update that replaced it; `installedAt` in the record survives an update and is reset by a reinstall.
