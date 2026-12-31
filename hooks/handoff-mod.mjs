/**
 * The hand-off mod (handoff-mod L1, L3, L4, L12): a thin adapter between the host and the look,
 * `deck/run-look.mjs`. On the main session's `turn.complete` it asks the look whether this session's hand-off
 * is due, clears, asks the look again once the clear has run (`cleared`, which confirms the lane's marker), and
 * submits the prompt that answered. A subagent's turn end does nothing. `session.start` runs the look's `start`
 * once. A clear the look answers while a turn has started (`turn.start` busy, `turn.complete` idle) waits for that
 * turn's end. The host delivers no event while a handler is awaited, so `turn.complete` starts this work and returns
 * at once: awaited, a queued prompt's turn ran unseen and closed the hand-off a clear was already asked for. The mod
 * arms no timer but two (handoff-no-wait L3): a submit refused, or one whose turn never starts
 * within 60 s, is handed to the look's `unstarted` to say aloud; and a let-go session's 30 s wake poll, which a
 * wake, a closed hand-off or a typed turn ends (idle-listen L6, L7).
 *
 * It reads no environment, fetches nothing and puts no deck text in an argv (A4): the argv is fixed, the look's
 * path is the module's own, and the one id passed on is shape-checked first. The submitted text is the fixed
 * literal alone, checked here too (standing-lander spec 5: the deck starts the lander). The host lets a mod
 * import nothing of Node's, so the path is worked out from `import.meta.url` by hand. The host's validator follows `$` only into functions declared at the
 * top of this file, so the session's state is passed beside it.
 */

const ITEM_ID = /^itm_[0-9a-f]{1,40}$/;
const PROMPT = /^Pick up the hand-off on the deck\.$/;

/** `<root>/deck/run-look.mjs` from this file's `file:` URL, `<root>/hooks/handoff-mod.mjs`; null off a file. */
function lookPath(url) {
  if (typeof url !== 'string' || !url.startsWith('file:///')) return null;
  const hooks = url.slice(0, url.lastIndexOf('/'));
  const root = decodeURIComponent(hooks.slice('file://'.length, hooks.lastIndexOf('/')));
  // `file:///C:/x` is `C:/x` on Windows; `file:///x` is `/x` elsewhere.
  return `${/^\/[A-Za-z]:\//.test(root) ? root.slice(1) : root}/deck/run-look.mjs`;
}

const LOOK = lookPath(import.meta.url);

/** A main session's transcript, the one path passed on; `deck/run-look.mjs` holds it to the same shape. */
const TRANSCRIPT = /^(?:[A-Za-z]:[\\/]|\/)(?:.*[\\/])?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jsonl$/;

/** What the summary is asked to keep (compaction-trial spec 10): what the run record lacks. Fixed, so no deck text goes in. */
const KEEP = 'The run record is saved apart from this summary and is handed over beside it, and it wins where the two ' +
  'differ. So keep what the record lacks: what the user said, in their own words; each decision with its reason; and what ' +
  'was tried and failed, with why. Leave out file contents and tool output that can be read again.';

/** How long the submitted prompt has to start its turn before the hand-off is said not to have started. */
const STARTED_MS = 60_000;

/** How often a let-go session asks whether a reply wakes it (idle-listen L6). */
const WAKE_POLL_MS = 30_000;

/** One run of the look: `{ outcome }`, or `{ why }` naming how it failed as one of the `failed` op's literals. */
async function attempt($, op, flags) {
  let ran;
  try {
    ran = await $.process.run(['node', LOOK, op, ...flags]);
  } catch {
    return { why: 'threw' };
  }
  if (ran?.exitCode !== 0) return { why: 'exited' };
  try {
    const outcome = JSON.parse(String(ran.stdout).trim().split('\n').pop());
    if (outcome !== null && typeof outcome === 'object') return { outcome };
  } catch {
    // not a JSON line: said below
  }
  return { why: 'unparsed' };
}

/**
 * The look's one `Outcome` line, or null for a look that failed. Every flag is a literal or a checked id. A failed
 * look that decides a reset is said by one `failed` look (handoff-mod-reasons L1, L2), whose own failure is left: the
 * mod writes no file, and `wake` polls too often to say each one.
 */
async function look($, op, ...flags) {
  const { outcome, why } = await attempt($, op, flags.flat()); // a list too: the host refuses `$` in a call with a spread
  if (why !== undefined && ['turn', 'open', 'cleared', 'uncompacted'].includes(op)) await attempt($, 'failed', ['--op', op, '--why', why]);
  return outcome ?? null;
}

/** The session's transcript as `turn`'s flag, or no flag, which the look answers with a clear. */
async function transcriptFlag($) {
  try {
    const { transcriptPath } = await $.session.info();
    return TRANSCRIPT.test(transcriptPath ?? '') ? ['--transcript', transcriptPath] : [];
  } catch {
    return [];
  }
}

/**
 * Act on a due outcome: a well-formed `clear` or `compact` resets the session, unless a turn has started since `turns`,
 * when the look was asked. Then it waits for that turn's end (`mod.due`, whose `turns` is none) and goes only while the
 * hand-off is open and no other start has taken it. Anything else, a failed look among them, does nothing.
 */
async function decide($, mod, due, turns) {
  if (!ITEM_ID.test(due?.id ?? '') || !['clear', 'compact', 'uncompacted'].includes(due.act)) return;
  if (due.act === 'uncompacted') return uncompacted($, mod, due.id, due.why);
  if (mod.turns !== turns) {
    if (mod.busy) {
      mod.due = due;
      return;
    }
    const now = mod.turns;
    const open = await look($, 'open', '--id', due.id);
    if (open?.act === 'open' && open.id === due.id && open.taken === false) await decide($, mod, due, now);
    return;
  }
  if (due.act === 'compact') await compact($, mod, due.id);
  else await handOff($, mod, due.id);
}

/** A size the host gave, as a flag, or no flag: the look logs a missing one as unread. */
const sizeFlag = (name, size) => (Number.isSafeInteger(size) && size >= 0 ? [name, String(size)] : []);

/** Compact, confirm the lane handed the record over, submit. The same session goes on; whatever fails clears it. */
async function compact($, mod, id) {
  const { turns } = mod;
  let result;
  try {
    result = await $.session.compact({ instructions: KEEP });
  } catch {
    return uncompacted($, mod, id, 'threw');
  }
  if (typeof result?.skip === 'string') return uncompacted($, mod, id, 'skipped');
  const sizes = [...sizeFlag('--before', result?.tokensBefore), ...sizeFlag('--after', result?.tokensAfter)];
  const taken = await look($, 'cleared', '--id', id, sizes);
  if (taken?.act === 'clear' && taken.id === id) return uncompacted($, mod, id, 'unhanded');
  return submit($, mod, id, taken, turns);
}

/**
 * Clear a hand-off that was not reset as asked, if the look finds it still open. Under a turn it waits for that turn's
 * end, and one that starts while the look runs has it asked again: a turn may close the hand-off, and then its record is
 * gone. A turn that never ends (the session closed) loses it, failing closed like a refused clear.
 */
async function uncompacted($, mod, id, why) {
  const { turns } = mod;
  if (mod.busy) {
    mod.due = { act: 'uncompacted', id, why };
    return;
  }
  const due = await look($, 'uncompacted', '--id', id, '--why', why);
  if (due?.act !== 'clear' || due.id !== id) return;
  if (mod.turns !== turns) await uncompacted($, mod, id, why);
  else await handOff($, mod, id);
}

/** Clear, confirm the lane's marker, and submit, unless the session is let go. */
async function handOff($, mod, id) {
  const { turns } = mod;
  await $.command.run({ command: 'clear' });
  const taken = await look($, 'cleared', '--id', id);
  // An idle hand-off lets the session go (idle-listen L1): cleared and empty, nothing submitted or watched.
  // It then asks the look every 30 s whether a reply wakes it (L6); the main session's next turn ends that first.
  if (taken?.act === 'letgo' && taken.id === id) {
    // A prompt typed while the clear ran has already ended it (L7).
    if (mod.turns !== turns) {
      await look($, 'wake', '--id', id, '--typed');
      return;
    }
    endLetGo(mod); // never two polls
    mod.letGo = { id };
    mod.poll = $.clock.every(WAKE_POLL_MS, () => poll($, mod));
    return;
  }
  await submit($, mod, id, taken, turns);
}

/**
 * Submit the first prompt `cleared` answered, and watch for its turn's start. Under a turn (a prompt typed during the
 * reset) it is kept, never queued: that turn has the lane's notice, and a queued prompt would close its next hand-off.
 * After a turn since `turns`, the reset's start, it goes only while the hand-off is open.
 */
async function submit($, mod, id, taken, turns) {
  if (taken?.act !== 'submit' || taken.id !== id || typeof taken.prompt !== 'string' || !PROMPT.test(taken.prompt)) return;
  if (mod.busy) {
    mod.due = taken;
    return;
  }
  if (mod.turns !== turns) {
    const now = mod.turns;
    const open = await look($, 'open', '--id', id);
    if (open?.act === 'open' && open.id === id) await submit($, mod, id, taken, now);
    return;
  }
  endSubmitted(mod);
  mod.submitted = { id };
  mod.noTurn = $.clock.after(STARTED_MS, () => unstarted($, mod, id, 'no turn'));
  try {
    await $.prompt.submit({ text: taken.prompt });
  } catch {
    await unstarted($, mod, id, 'refused');
  }
}

/** A main turn has ended: a reset it held, else what the look says is due, else the first prompt it held. */
async function turnEnded($, mod) {
  const { due: held, turns } = mod;
  mod.due = null;
  if (held && held.act !== 'submit') return decide($, mod, held);
  const flags = await transcriptFlag($);
  const due = await look($, 'turn', flags);
  if (held && !ITEM_ID.test(due?.id ?? '')) return submit($, mod, held.id, held);
  return decide($, mod, due, turns);
}

/** The let-go is over, by a wake, a typed turn or a closed hand-off: its poll is cancelled. */
function endLetGo(mod) {
  mod.poll?.cancel();
  mod.poll = mod.letGo = null;
}

/** One wake poll: `clear` runs the hand-off, `gone` ends the let-go, anything else, a failed look among them, waits. */
async function poll($, mod) {
  const id = mod.letGo?.id;
  if (mod.busy || mod.polling || !ITEM_ID.test(id ?? '')) return;
  mod.polling = true;
  try {
    const woken = await look($, 'wake', '--id', id);
    if (mod.letGo?.id !== id) return; // a typed turn ended it while the look ran
    if (woken?.act === 'gone') endLetGo(mod);
    if (woken?.act !== 'clear' || woken.id !== id) return;
    endLetGo(mod);
    await handOff($, mod, id);
  } catch {
    // A refused clear leaves the wake claimed: it fails closed, never twice.
  } finally {
    mod.polling = false;
  }
}

/** The submitted prompt's turn started, or will be said not to have: either way the watch for it ends. */
function endSubmitted(mod) {
  mod.noTurn?.cancel();
  mod.noTurn = mod.submitted = null;
}

/** Say once that the submitted prompt did not start its turn. */
async function unstarted($, mod, id, why) {
  if (mod.submitted?.id !== id) return;
  endSubmitted(mod);
  await look($, 'unstarted', '--id', id, '--why', why);
}

export function register(on) {
  if (LOOK === null) return;
  // One session's state: `register` runs once per session (and again on a reload, which drops the timers too).
  const mod = { busy: false, turns: 0, submitted: null, started: false, due: null, noTurn: null, letGo: null, poll: null, polling: false };

  on('session.start', async ($, e, next) => {
    const result = await next(e);
    // The host does not refire it after a /clear; the flag keeps a second `start` out regardless.
    if (!mod.started) {
      mod.started = true;
      await look($, 'start');
    }
    return result;
  });

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      mod.busy = true;
      mod.turns += 1;
      if (mod.submitted) endSubmitted(mod);
      // A prompt typed into a let-go session ends the let-go (idle-listen L7); the turn does not wait on the look.
      const id = mod.letGo?.id;
      if (id !== undefined) {
        endLetGo(mod);
        look($, 'wake', '--id', id, '--typed');
      }
    }
    return next(e);
  });

  on('turn.complete', async ($, e, next) => {
    const result = await next(e);
    if (e.agentId !== undefined) return result;
    mod.busy = false;
    // Not awaited, so a turn that starts meanwhile is seen (above). A refused clear (the Stop hold) leaves the claim
    // taken: the hand-off fails closed, never twice.
    turnEnded($, mod).catch(() => {});
    return result;
  });
}
