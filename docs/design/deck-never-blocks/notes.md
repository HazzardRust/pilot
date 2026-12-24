# deck-never-blocks: design notes

- Every deck post goes through one route, `/api/tool`, and `runTool`; `callTool` has no other production caller. That is why the gate reads can sit in `runTool` alone.
- The process list is read by seven callers, not one: a grep for `processTable` misses `landChildOf`'s default in `land-child.mjs`, which `Land again` reaches from inside the store write.
- `adoptLandings` and `startQueued` run in that order in `main()` because the first is synchronous today. Once it waits, the order has to be made by the code (L8).
- `watch` settles on whichever comes first, the close or the limit. Today the stop is synchronous, so the limit always wins; with a stop that waits, the close wins unless it is held (L13).
- `worker.terminate()` cannot cut a synchronous child-process call short, so a limit on a job belongs on the child, not on the worker (L6). From the Node model, not probed here.
- The script that timed each call in §3 was lost with its scratchpad; the figures are 3 runs each, taken with 9 daemons running.
- `pilot base` prints `hazzardrust-pilot` here; this run is cut from `feat/edge-cases-in-plans`, whose edge-case check its plan needs.
