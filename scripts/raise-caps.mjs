/**
 * A landing raises its own process cap (landing-fixes spec 3-6; A1-A3, A7): the pure decision on a red run's
 * output, and the edit of the gate's source. Only the gate says that its caps were all that was red; nothing here
 * works that out from the log.
 */

/** The gate's last line when a passed ceiling is all that made it red. */
export const CAPS_ONLY = 'gate: red only on the process caps';

/** How far over its caps one landing may be, summed per cap over its merges (A1). */
const LIMIT = 100;

/** Each cap: what the gate's lines call its count, and what a new cap adds to one, the standing range and Windows-CI delta. */
const CAPS = [
  { name: 'SPAWN_CEILING', kind: 'spawns', room: 21 },
  { name: 'GIT_CEILING', kind: 'git', room: 18 },
];

const declared = (name) => new RegExp(`^export const ${name} = (\\d+);`, 'm');
/** The cap `name` in the gate's source, or undefined. */
const capIn = (gateText, name) => {
  const found = declared(name).exec(gateText);
  return found === null ? undefined : Number(found[1]);
};

// `[ ]` is one space: with a bare one, hidden-spawns.test.mjs reads `spawns (` as a call that starts a process.
const COUNTED = /^spawns[ ](?<spawns>\d+) \(node \d+, git (?<git>\d+), other \d+\)$/;

/**
 * What a red run's `output` lets a landing raise. Null unless the output's last gate, the one after its last `spawns` line, ends on
 * `CAPS_ONLY` with only npm's own lines behind it, over the caps `gateText`, the tested commit's gate, holds. `spent` is
 * how far over the landing's earlier merges were; `{ refused }` says which cap this one takes past `LIMIT`, else
 * `{ raises, spent }`, a raise for each cap passed and no other.
 */
export function capRaise(output, gateText, spent) {
  const lines = output.split(/\r?\n/);
  const last = lines.slice(Math.max(0, lines.findLastIndex((line) => COUNTED.test(line))));
  const counts = COUNTED.exec(last[0])?.groups;
  const verdict = last.indexOf(CAPS_ONLY);
  if (counts === undefined || verdict === -1 || !last.slice(verdict + 1).every((line) => line.trim() === '' || line.startsWith('npm '))) return null;
  const raises = [];
  const now = { ...spent };
  for (const { name, kind, room } of CAPS) {
    const cap = capIn(gateText, name);
    if (cap === undefined) return null;
    const said = last.map((line) => new RegExp(`^${kind} over (\\d+)(;|$)`).exec(line)).find(Boolean);
    if (said === undefined) continue;
    const count = Number(counts[kind]);
    const over = count - cap;
    if (Number(said[1]) !== cap || over <= 0) return null;
    now[kind] += over;
    if (now[kind] > LIMIT) {
      const before = spent[kind] > 0 ? `, after ${spent[kind]} earlier in this landing` : '';
      return { refused: `${kind} ${count} is ${over} over its cap ${cap}${before}; a landing raises a cap by at most ${LIMIT}` };
    }
    raises.push({ name, from: cap, to: count + room, count });
  }
  return raises.length === 0 ? null : { raises, spent: now };
}

/** Land's line for one raise, which the closing report reads. */
export const raiseLine = ({ name, from, to, count }) => `cap raised: ${name} ${from} to ${to}, count ${count}`;

/**
 * `gateText` with each of `raises` made and one dated entry above the caps: the landing's `tip`, the run's `counts`, and
 * up to three of the `tests` the merge changed as the likely cause. A name keeps only `[\w./@-]`, so none ends the comment.
 */
export function raisedText(gateText, raises, { date, tip, counts, tests }) {
  const plain = (name) => name.replace(/[^\w./@-]/g, '');
  const more = tests.length > 3 ? ` and ${tests.length - 3} more` : '';
  const cause = tests.length === 0 ? 'no test file changed; unattributed.' : `${tests.slice(0, 3).map(plain).join(', ')}${more}, which the merge changed.`;
  const eol = gateText.includes('\r\n') ? '\r\n' : '\n';
  const entry = [
    ` * ${date}, raised by the landing of ${plain(tip)}, ${counts ?? 'no test counts'}: ${raises.map(({ name, from, count }) => `${name}, count ${count}, ${count - from} over ${from}`).join('; ')}.`,
    ` *   Likely cause: ${cause}`,
    ` *   ${raises.map(({ name, to, count }) => `${name} is ${count}+${to - count}`).join('; ')}.`,
    ' */',
    '',
  ].join(eol);
  const dated = gateText.replace(/^( \*\/\r?\n)?(?=export const SPAWN_CEILING = )/m, (end) => (end === '' ? `/**${eol}${entry}` : entry));
  return raises.reduce((text, { name, to }) => text.replace(declared(name), () => `export const ${name} = ${to};`), dated);
}

/** Throws unless `gateText` holds each of `raises`: the edit read back before it is pushed. */
export function assertRaised(gateText, raises) {
  const lost = raises.find(({ name, to }) => capIn(gateText, name) !== to);
  if (lost) throw new Error(`pilot's own edits broke a check: ${lost.name} does not read ${lost.to}`);
}
