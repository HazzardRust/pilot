# idle-listen design notes

- `deck/idle.mjs` is taken: it is the deck's own idle exit (ADR 0136, process-gc S12). The new rule is `deck/listen-idle.mjs`.
- `deck/test/idle-wake.test.mjs` is yellow-never-idle's wake of a parked pilot (`noteIdle`, `armIdle`). It is unrelated to this let-go wake.
- The installed plugin cache (0.9.11) is older than the source under the same version. `pilot base` prints `base main`, the stale cache (ADR 0231). The run's base is `hazzardrust-pilot`.
- The fake host in `hooks/test/handoff-mod.test.mjs:37-69` already offers `$.clock.after` and `$.clock.every`. S4 and S5 build their tests on it.
- The race S2 must survive: the pilot starts a background `pilot wait` and ends its turn at once. The Stop hook may then read `heldWaits` before that wait has parked (L8).
- `cleared` (`deck/run-look.mjs:242`) deletes `posted-<pid>.stamp` first. On a let-go it must keep the stamp, because S5's `wake` checks ownership with it.
- The `turn` cooldown (5 min, `CLEAR_COOLDOWN_MS`) is stamped by the let-go clear. `wake` must not consult it, or a reply within 5 min of the let-go waits.
