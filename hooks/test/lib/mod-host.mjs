/**
 * The hand-off mod's fake host, shared by its tests (`hooks/test/handoff-mod*.test.mjs`). Under `test/lib/`, which
 * the test glob leaves out, because this file has no `test()` of its own.
 *
 * `$` records each call. The look answers `outcomes[op]` as its one stdout line; an array answers its items in
 * turn, the last one standing, and an op with no outcome exits 1. `$.clock` runs only when the test calls
 * `advance(ms)`. `$.session` is there when `session` is given: `{ transcriptPath, compact }`, `compact` a function that
 * answers or throws as the host's does.
 */
export function host(outcomes, session) {
  const calls = [];
  const timers = new Set();
  let now = 0;
  const arm = (ms, fn, every) => {
    const timer = { at: now + ms, ms, fn, every };
    timers.add(timer);
    return { cancel: () => timers.delete(timer) };
  };
  const answer = (op) => {
    const outcome = outcomes[op];
    return Array.isArray(outcome) ? (outcome.length > 1 ? outcome.shift() : outcome[0]) : outcome;
  };
  const $ = {
    process: {
      run: async (argv, init) => {
        calls.push({ call: 'process.run', argv, init, at: now });
        const outcome = answer(argv[2]);
        return outcome === undefined ? { exitCode: 1, stdout: '', stderr: 'no' } : { exitCode: 0, stdout: `${JSON.stringify(outcome)}\n`, stderr: '' };
      },
    },
    command: { run: async (input) => { calls.push({ call: 'command.run', input, at: now }); return {}; } },
    ...(session && {
      session: {
        info: async () => ({ transcriptPath: session.transcriptPath }),
        compact: async (input) => { calls.push({ call: 'session.compact', input, at: now }); return session.compact(input); },
      },
    }),
    prompt: { submit: async (input) => { calls.push({ call: 'prompt.submit', input, at: now }); return {}; } },
    clock: {
      now: async () => now,
      after: (ms, fn) => arm(ms, fn, false),
      every: (ms, fn) => arm(ms, fn, true),
    },
  };
  /** Wind the clock on by `ms`, firing each timer due on the way, in order, and awaiting what it started. */
  async function advance(ms) {
    const end = now + ms;
    for (;;) {
      const [due] = [...timers].filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at);
      if (!due) break;
      now = due.at;
      if (due.every) due.at += due.ms;
      else timers.delete(due);
      await due.fn();
    }
    now = end;
  }
  const looks = (op) => calls.filter(({ call, argv }) => call === 'process.run' && argv[2] === op);
  return { $, calls, timers, advance, looks };
}

/** A hook whose call also waits for the work it left running: the fakes answer in microtasks, so one macrotask is enough. */
export const settled = (handler) => async (...args) => {
  const result = await handler(...args);
  await new Promise((resolve) => { setImmediate(resolve); });
  return result;
};

/**
 * The host's own order (probed on Claude Code 2.1.358): one event at a time, each delivered only once the handler of
 * the one before has returned. So an event sent while a handler is awaited is not seen by it.
 */
export function inOrder(hooks) {
  let last = Promise.resolve();
  return (event, ...args) => (last = last.then(() => hooks[event](...args)));
}
