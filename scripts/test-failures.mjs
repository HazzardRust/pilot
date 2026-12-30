/**
 * The failed tests a run's output names, Node's and cargo's, each with why (test-turns spec 4): `late` when its message
 * says no answer came in time, `wrong` for any other message, `unexplained` when the output holds none, as after a
 * program that ended before it printed them.
 */

/** The words a failure for want of an answer in time is told in; one not listed here reads `wrong`. */
const LATE = [
  /test timed out after/,
  /timeout: global/,
  /none after \d+ ?ms/,
  /not within/,
  /TimeoutError/,
  /before the deadline/,
  /(^\s*|\n\s*error: '|panicked at .*\n).*no answer came/, // the failure itself, not a refused stop printed under a wrong answer
  /: Timeout\b/, // a Rust `recv_timeout`
];

const kindOf = (message) => (message.trim() === '' ? 'unexplained' : LATE.some((words) => words.test(message)) ? 'late' : 'wrong');

/**
 * Node's failures: the spec reporter's ✖ lines or TAP's `not ok`, at the start of a line only, since an indented one is
 * a subtest's, or a line inside another test's dump. The indented lines below a name are its message. The spec
 * reporter's closing list repeats each failure with its message and leaves out the parents, so where there is one, it
 * alone is read; the last, since a test can print such a line itself.
 */
function nodeFailures(lines) {
  const from = lines.lastIndexOf('✖ failing tests:') + 1;
  const messages = new Map();
  let name;
  for (const line of lines.slice(from)) {
    if (/^(\s|$)/.test(line)) {
      if (name !== undefined) messages.set(name, `${messages.get(name)}${line}\n`);
      continue;
    }
    name = (/^✖\s+(.+?)(?:\s+\([\d.]+m?s\))?\s*$/.exec(line) ?? /^not ok \d+ - (.+?)\s*$/.exec(line))?.[1];
    if (name !== undefined && !messages.has(name)) messages.set(name, '');
  }
  return messages;
}

/** Cargo's failures: a `test <name> ... FAILED` line each, its message under `---- <name> stdout ----`. */
function cargoFailures(lines) {
  const messages = new Map();
  let name;
  for (const line of lines) {
    const failed = /^test (.+?)(?: - should panic)? \.\.\. FAILED$/.exec(line)?.[1];
    if (failed !== undefined && !messages.has(failed)) messages.set(failed, '');
    const block = /^---- (.+?)(?: - should panic)? stdout ----$/.exec(line)?.[1];
    if (block !== undefined || /^failures:$/.test(line)) name = block;
    else if (messages.has(name)) messages.set(name, `${messages.get(name)}${line}\n`);
  }
  return messages;
}

/** Each failed test `output` names, once: `{ name, kind }`; none for a run that names no test, such as a compile error. */
export function failuresOf(output) {
  const lines = output.split(/\r?\n/);
  return [...nodeFailures(lines), ...cargoFailures(lines)].map(([name, message]) => ({ name, kind: kindOf(message) }));
}

/** Whether any line of `output` is a failed test's, also one `failuresOf` does not name: inside another test, or in a Rust program that crashed. */
export const showsFailure = (output) => /^\s*(✖ |not ok \d)|^test .+ \.\.\. FAILED\b|^error: test failed\b/m.test(output);

/** How many failed tests a red line names before it counts the rest. */
export const NAMED = 3;

/** `; failing: <name> (<kind>), <name> (<kind>) (+n more)` for a red line, or nothing when no failed test is named. */
export function failingPart(failures) {
  if (failures.length === 0) return '';
  const names = failures.slice(0, NAMED).map(({ name, kind }) => `${name} (${kind})`).join(', ');
  return `; failing: ${names}${failures.length > NAMED ? ` (+${failures.length - NAMED} more)` : ''}`;
}
