/**
 * handoff-mod S1 and S3: the mod, `hooks/handoff-mod.mjs`, is a thin adapter (L1). On the main session's
 * `turn.complete` it runs the look, clears, runs the look's `cleared`, and submits what that answered (L3); a
 * subagent's turn end does nothing (L4). S3: busy and idle from `turn.start` and `turn.complete`, `start` once at
 * `session.start`, and a submit that never started said aloud; handoff-no-wait S3: no timer but that one. The
 * host is faked: `on` collects the hooks, `$` records each call, and `$.clock` is a hand-wound clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { register } from '../handoff-mod.mjs';
import { host, inOrder, settled } from './lib/mod-host.mjs';

const LOOK = fileURLToPath(new URL('../../deck/run-look.mjs', import.meta.url));
const ID = 'itm_0123456789ab';
const PROMPT = 'Pick up the hand-off on the deck.';
/** The look's word for a hand-off still open that no start has taken. */
const OPEN = { act: 'open', id: ID, taken: false };

/** The mod's hooks, as the host would hold them, from one `register`. */
function hooksOf() {
  const hooks = {};
  register((event, handler) => { hooks[event] = event === 'turn.complete' ? settled(handler) : handler; });
  assert.equal(typeof hooks['turn.complete'], 'function', 'the mod hooks turn.complete');
  return hooks;
}

const hookOf = () => hooksOf()['turn.complete'];

const turnEnd = { answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' };
const turnStart = { text: '', turnId: 't2' };
const next = async () => 'the rest';

test('turn.complete runs the look, clears, then submits', async () => {
  const { $, calls } = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT } });
  const result = await hookOf()($, turnEnd, next);

  assert.equal(result, 'the rest', "the turn's own result stands");
  assert.deepEqual(calls.map(({ call }) => call), ['process.run', 'command.run', 'process.run', 'prompt.submit']);
  const [turn, clear, cleared, submit] = calls;
  assert.equal(turn.argv[0], 'node');
  assert.equal(path.resolve(turn.argv[1]), LOOK, "the look's path is the module's own");
  assert.deepEqual(turn.argv.slice(2), ['turn']);
  assert.deepEqual(clear.input, { command: 'clear' });
  assert.equal(path.resolve(cleared.argv[1]), LOOK);
  assert.deepEqual(cleared.argv.slice(2), ['cleared', '--id', ID]);
  assert.deepEqual(submit.input, { text: PROMPT });
});

test("a subagent's turn.complete does nothing", async () => {
  const { $, calls } = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT } });
  const result = await hookOf()($, { ...turnEnd, agentId: 'a1' }, next);

  assert.equal(result, 'the rest');
  assert.deepEqual(calls, []);
});

test('a look that fails, a malformed id or a prompt that is not the literal clears or submits nothing', async () => {
  const cases = [
    [{}, ['process.run', 'process.run']], // the look exited non-zero, and its `failed` look too
    [{ turn: { act: 'none', why: 'this session posted no hand-off' } }, ['process.run']],
    [{ turn: { act: 'clear', id: 'itm_../x' } }, ['process.run']],
    [{ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: '/exit' } }, ['process.run', 'command.run', 'process.run']],
    [{ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: [PROMPT] } }, ['process.run', 'command.run', 'process.run']],
    [{ turn: { act: 'clear', id: ID }, cleared: { act: 'said', id: ID, why: 'no marker' } }, ['process.run', 'command.run', 'process.run']],
  ];
  for (const [outcomes, expected] of cases) {
    const { $, calls } = host(outcomes);
    await hookOf()($, turnEnd, async () => undefined);
    assert.deepEqual(calls.map(({ call }) => call), expected, JSON.stringify(outcomes));
  }
});

// standing-lander S7 (spec 5): the deck starts the lander, so a prompt still asking the pilot to spawn one is refused.
test('a prompt carrying a lander line submits nothing; the bare literal is submitted', async () => {
  const landerLine = `${PROMPT} Spawn pilot-lander itm_0123456789ab.`;
  const refused = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: landerLine } });
  await hookOf()(refused.$, turnEnd, next);
  assert.deepEqual(refused.calls.map(({ call }) => call), ['process.run', 'command.run', 'process.run']);

  const taken = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT } });
  await hookOf()(taken.$, turnEnd, next);
  assert.deepEqual(taken.calls.at(-1).input, { text: PROMPT });
});

// handoff-mod-reasons S1 (L1, L2): a `turn` or `cleared` look that comes back null is said by one `failed` look.
test('a failed turn or cleared look is said by one failed look, and a failed failed look by nothing', async () => {
  const fails = {
    exited: async () => ({ exitCode: 1, stdout: '', stderr: 'no' }),
    unparsed: async () => ({ exitCode: 0, stdout: 'not a JSON line\n', stderr: '' }),
    threw: async () => { throw new Error('the host would not run it'); },
  };
  for (const op of ['turn', 'cleared']) {
    for (const [why, fail] of Object.entries(fails)) {
      // No `failed` outcome: the failed look exits 1 itself, and nothing follows it.
      const { $, calls, looks } = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT } });
      const run = $.process.run;
      $.process.run = async (argv) => {
        if (argv[2] !== op) return run(argv);
        calls.push({ call: 'process.run', argv });
        return fail();
      };

      assert.equal(await hookOf()($, turnEnd, next), 'the rest', `${op} ${why}`);

      const failed = looks('failed');
      assert.deepEqual(failed.map(({ argv }) => argv.slice(2)), [['failed', '--op', op, '--why', why]], `${op} ${why}: one failed look`);
      assert.equal(path.resolve(failed[0].argv[1]), LOOK);
      assert.equal(calls.at(-1), failed[0], `${op} ${why}: nothing after the failed look`);
      assert.equal(calls.filter(({ call }) => call === 'prompt.submit').length, 0, `${op} ${why}: nothing submitted`);
    }
  }
});

test('a failed start look is not said', async () => {
  const { $, looks } = host({});
  await hooksOf()['session.start']($, { cwd: '/repo', surface: 'terminal', isInteractive: true }, next);
  assert.deepEqual(looks('failed'), []);
});

// idle-listen S4 (L1): an idle hand-off's clear lets the session go, empty, with nothing submitted or watched.
test('an idle clear submits nothing', async () => {
  const { $, calls, advance, looks } = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'letgo', id: ID }, unstarted: { act: 'said', id: ID, why: 'no turn' } });

  assert.equal(await hookOf()($, turnEnd, next), 'the rest');
  await advance(120_000);

  assert.equal(calls.filter(({ call }) => call === 'command.run').length, 1, 'one clear');
  assert.equal(calls.filter(({ call }) => call === 'prompt.submit').length, 0, 'nothing submitted');
  assert.equal(looks('unstarted').length, 0, 'a let-go is not a hand-off that did not start');
});

test("a refused clear (the Stop hold) submits nothing and the turn's result stands", async () => {
  const { $, calls } = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT } });
  $.command.run = async () => { calls.push({ call: 'command.run' }); throw new Error('refused until the user types'); };

  assert.equal(await hookOf()($, turnEnd, next), 'the rest');
  assert.deepEqual(calls.map(({ call }) => call), ['process.run', 'command.run']);
});

test('no timer is armed but the 60 s started check, whatever the turn look answers', async () => {
  // `held` is no longer an answer the look gives (S1); one that arrives anyway arms nothing either.
  const cases = [
    [{ act: 'clear', id: ID }, [60_000]],
    [{ act: 'none', why: 'this session posted no hand-off' }, []],
    [{ act: 'held', id: ID, until: 100_000 }, []],
  ];
  for (const [turn, afters] of cases) {
    const { $, advance, looks } = host({ turn, cleared: { act: 'submit', id: ID, prompt: PROMPT } });
    const armed = [];
    const { after, every } = $.clock;
    $.clock.after = (ms, fn) => { armed.push(['after', ms]); return after(ms, fn); };
    $.clock.every = (ms, fn) => { armed.push(['every', ms]); return every(ms, fn); };

    await hooksOf()['turn.complete']($, turnEnd, next);
    await advance(1_200_000);

    assert.deepEqual(armed, afters.map((ms) => ['after', ms]), JSON.stringify(turn));
    assert.equal(looks('turn').length, 1, `${turn.act}: only the turn end looks`);
  }
});

test('a clear answered to a look a turn overtook waits for that turn to end', async () => {
  const { $, calls } = host({ turn: { act: 'clear', id: ID }, open: OPEN, cleared: { act: 'submit', id: ID, prompt: PROMPT } });
  const hooks = hooksOf();
  const run = $.process.run;
  $.process.run = async (argv) => {
    const answer = await run(argv);
    if (argv[2] === 'turn') await hooks['turn.start']($, turnStart, next); // the user typed while the look ran
    return answer;
  };

  await hooks['turn.complete']($, turnEnd, next);
  assert.equal(calls.filter(({ call }) => call === 'command.run').length, 0, 'no clear mid-turn');
  $.process.run = run;
  await hooks['turn.complete']($, turnEnd, next);

  assert.deepEqual(calls.map(({ call, argv }) => argv?.[2] ?? call), ['turn', 'open', 'command.run', 'cleared', 'prompt.submit'], 'asked again, since the turn may have closed it');
});

test('session.start runs start once', async () => {
  const { $, looks } = host({ start: { act: 'none', why: 'reported in' }, turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT } });
  const hooks = hooksOf();

  assert.equal(typeof hooks['session.start'], 'function', 'the mod hooks session.start');
  assert.equal(await hooks['session.start']($, { cwd: '/repo', surface: 'terminal', isInteractive: true }, next), 'the rest');
  await hooks['turn.complete']($, turnEnd, next); // clears and submits; the host does not refire session.start
  await hooks['turn.start']($, turnStart, next);
  await hooks['turn.complete']($, turnEnd, next);

  assert.deepEqual(looks('start').map(({ argv }) => argv.slice(2)), [['start']]);
});

test('a refused submit is said', async () => {
  const { $, calls, advance, looks } = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT }, unstarted: { act: 'said', id: ID, why: 'refused' } });
  $.prompt.submit = async () => { calls.push({ call: 'prompt.submit' }); throw new Error('refused until the user types'); };

  assert.equal(await hookOf()($, turnEnd, next), 'the rest');
  await advance(120_000);

  assert.deepEqual(looks('unstarted').map(({ argv }) => argv.slice(2)), [['unstarted', '--id', ID, '--why', 'refused']]);
});

test('no turn.start within 60 s is said; one inside it is not', async () => {
  // A subagent's turn start is not the submitted turn's.
  for (const [startedAt, start] of [[null, null], [30_000, turnStart], [30_000, { ...turnStart, agentId: 'a1' }]]) {
    const { $, advance, looks } = host({ turn: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT }, unstarted: { act: 'said', id: ID, why: 'no turn' } });
    const hooks = hooksOf();

    await hooks['turn.complete']($, turnEnd, next);
    if (startedAt !== null) {
      await advance(startedAt);
      await hooks['turn.start']($, start, next);
    }
    await advance(120_000);

    const expected = start?.agentId === undefined && start !== null ? [] : [['unstarted', '--id', ID, '--why', 'no turn']];
    assert.deepEqual(looks('unstarted').map(({ argv }) => argv.slice(2)), expected, `turn.start at ${startedAt}`);
  }
});


// --- compaction-trial S1: compact in place of a clear ------------------------------------------------------

const TRANSCRIPT = '/w/projects/p/3cab93a1-875a-4fce-8a23-a5ac6d2368cc.jsonl';
/** What the host answered a real compaction with (Claude Code 2.1.358), less its messages. */
const COMPACTED = { messages: [], tokensBefore: 106843, tokensAfter: 7071 };

/** The mod on a host whose look says `compact` and whose compaction does what `compact` does. */
function compacting(compact, outcomes = {}) {
  const hooks = hooksOf();
  const kit = host(
    { turn: { act: 'compact', id: ID }, uncompacted: { act: 'clear', id: ID }, cleared: { act: 'submit', id: ID, prompt: PROMPT }, ...outcomes },
    { transcriptPath: TRANSCRIPT, compact: () => compact(kit, hooks) },
  );
  const steps = () => kit.calls.map(({ call, argv }) => argv?.[2] ?? call);
  return { ...kit, hooks, steps, end: () => hooks['turn.complete'](kit.$, turnEnd, next) };
}

test('a compaction keeps the session, then submits the first prompt', async () => {
  const { calls, looks, steps, end } = compacting(async () => COMPACTED);
  await end();

  assert.deepEqual(steps(), ['turn', 'session.compact', 'cleared', 'prompt.submit'], 'and no clear');
  assert.deepEqual(looks('turn')[0].argv.slice(3), ['--transcript', TRANSCRIPT]);
  assert.deepEqual(looks('cleared')[0].argv.slice(3), ['--id', ID, '--before', '106843', '--after', '7071']);
  assert.equal(calls.at(-1).input.text, PROMPT);
});

test('a compaction that throws or is skipped clears once, on the same hand-off', async () => {
  const fails = { threw: async () => { throw new Error('no'); }, skipped: async () => ({ skip: 'Compaction blocked by PreCompact hook' }) };
  for (const [why, fail] of Object.entries(fails)) {
    const { looks, steps, end } = compacting(fail);
    await end();
    assert.deepEqual(steps(), ['turn', 'session.compact', 'uncompacted', 'command.run', 'cleared', 'prompt.submit'], why);
    assert.deepEqual(looks('uncompacted')[0].argv.slice(3), ['--id', ID, '--why', why]);
  }
});

test('a compaction that failed under a turn clears only at its end, and not once the hand-off is closed', async () => {
  for (const [outcome, after] of [[{ act: 'clear', id: ID }, ['uncompacted', 'command.run', 'cleared', 'prompt.submit']], [{ act: 'none', why: 'closed' }, ['uncompacted']]]) {
    const { looks, steps, end } = compacting(async ({ $ }, hooks) => {
      await hooks['turn.start']($, turnStart, next);
      throw new Error('a turn is running');
    }, { uncompacted: outcome });

    await end();
    assert.deepEqual(steps(), ['turn', 'session.compact'], 'nothing while the turn runs');
    await end();
    assert.deepEqual(steps().slice(2), after);
    assert.equal(looks('uncompacted')[0].argv.at(-1), 'threw');
  }
});

test('a compaction that handed nothing over clears', async () => {
  const { steps, end } = compacting(async () => COMPACTED, { cleared: [{ act: 'clear', id: ID }, { act: 'submit', id: ID, prompt: PROMPT }] });
  await end();
  assert.deepEqual(steps(), ['turn', 'session.compact', 'cleared', 'uncompacted', 'command.run', 'cleared', 'prompt.submit']);
});

test('a turn the host starts while the look runs holds the clear, and closing the hand-off drops it', async () => {
  const { $, calls } = host({ turn: { act: 'clear', id: ID }, open: { act: 'none', why: 'closed' } });
  const hooks = {};
  register((event, handler) => { hooks[event] = handler; });
  const send = inOrder(hooks);
  const { run } = $.process;
  $.process.run = async (argv) => {
    if (argv[2] === 'turn') send('turn.start', $, turnStart, next); // a queued prompt's turn: not awaited, as in the host
    await new Promise((resolve) => { setImmediate(resolve); }); // a real look takes a process's time
    return run(argv);
  };
  const quiet = () => new Promise((resolve) => { setTimeout(resolve, 20); });

  await send('turn.complete', $, turnEnd, next);
  await quiet();
  assert.deepEqual(calls.map(({ call, argv }) => argv?.[2] ?? call), ['turn'], 'no clear under the turn');
  await send('turn.complete', $, turnEnd, next);
  await quiet();
  assert.deepEqual(calls.map(({ call, argv }) => argv?.[2] ?? call), ['turn', 'open'], 'nor after it: its record was taken');
});

test('a prompt typed during a compaction holds the first prompt, which goes only while the hand-off is open', async () => {
  const NEXT = 'itm_ba9876543210';
  const cases = [
    ['left open', { act: 'none', why: 'no' }, { ...OPEN, taken: true }, ['turn', 'open', 'prompt.submit']],
    ['closed', { act: 'none', why: 'no' }, { act: 'none', why: 'closed' }, ['turn', 'open']],
    ['closed, and a new one posted', { act: 'clear', id: NEXT }, undefined, ['turn', 'command.run', 'cleared']],
  ];
  for (const [what, second, open, after] of cases) {
    const { $, hooks, steps, end } = compacting(async () => {
      await hooks['turn.start']($, turnStart, next);
      return COMPACTED;
    }, { turn: [{ act: 'compact', id: ID }, second], open });
    await end();
    assert.deepEqual(steps(), ['turn', 'session.compact', 'cleared'], `${what}: nothing queued behind the typed turn`);
    await end();
    assert.deepEqual(steps().slice(3), after, what);
  }
});

test('a turn that came and went while the look answered has the clear asked again', async () => {
  const { $, hooks, steps, end } = compacting(null, { turn: [{ act: 'clear', id: ID }, { act: 'none', why: 'no' }], open: { act: 'none', why: 'closed' } });
  const { run } = $.process;
  $.process.run = async (argv) => {
    $.process.run = run;
    const answer = await run(argv);
    await hooks['turn.start']($, turnStart, next);
    await end();
    return answer;
  };
  await end();
  await new Promise((resolve) => { setTimeout(resolve, 20); });

  assert.deepEqual(steps(), ['turn', 'turn', 'open'], 'and no clear: that turn closed the hand-off');
});

test('a turn that overtakes a due compaction holds it, and it is still a compaction at that turn\'s end', async () => {
  const cases = [
    ['open', OPEN, ['open', 'session.compact', 'cleared', 'prompt.submit']],
    ['picked up by another session', { ...OPEN, taken: true }, ['open']],
    ['closed', { act: 'none', why: 'closed' }, ['open']],
  ];
  for (const [what, open, after] of cases) {
    const { $, hooks, steps, end } = compacting(async () => COMPACTED, { open });
    const { run } = $.process;
    $.process.run = async (argv) => {
      if (argv[2] === 'turn') await hooks['turn.start']($, turnStart, next);
      return run(argv);
    };
    await end();
    assert.deepEqual(steps(), ['turn'], `${what}: nothing under the turn`);
    await end();
    assert.deepEqual(steps().slice(1), after, what);
  }
});

test('a turn that came and went during the reset has the first prompt sent only while the hand-off is open', async () => {
  for (const [open, sent] of [[{ ...OPEN, taken: true }, 1], [{ act: 'none', why: 'closed' }, 0]]) {
    const { calls, end } = compacting(async ({ $ }, hooks) => {
      await hooks['turn.start']($, turnStart, next);
      hooks['turn.complete']($, turnEnd, next);
      return COMPACTED;
    }, { turn: [{ act: 'compact', id: ID }, { act: 'none', why: 'no' }], open });
    await end();
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    assert.equal(calls.filter(({ call }) => call === 'prompt.submit').length, sent);
  }
});

test('a failed look after a compaction is said', async () => {
  const { looks, end } = compacting(async () => { throw new Error('no'); }, { uncompacted: undefined });
  await end();
  assert.deepEqual(looks('failed').map(({ argv }) => argv.slice(3)), [['--op', 'uncompacted', '--why', 'exited']]);
});
