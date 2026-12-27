#!/usr/bin/env node
/**
 * A pilot lane's shell edit of a git-tracked file is refused before it runs (audit-f12 spec 1, 4-7).
 *
 * Runs on PreToolUse for Bash. `sed -i`, a heredoc fed to `cat`/`tee` and an `echo`/`printf`
 * redirected into a file (L3) mangle escapes and line endings through Git Bash, so the call is
 * denied (L1) with a reason naming the file and the Edit and Write tools. Heredoc bodies and
 * quoted strings are data, never commands or redirections (L5). Tracked
 * means `git ls-files` at hook time, asked only once a candidate exists, once per target dir
 * (L2). Every error fails open (L4); nothing is posted, and the reason says it is not a blocked
 * step. A relative target after a leading literal `cd <dir> &&` resolves against that dir; after
 * any other `cd` a relative target names an unknown dir and passes (L7).
 *
 * A lane's `git push` is read for personal text first, by `scripts/personal.mjs` (private-run-files spec 5, L8). That
 * check fails closed: a push it cannot read is refused with the reason, since what has left cannot be taken back.
 */

'use strict';

const { execFileSync, spawnSync } = require('child_process');
const path = require('path');
const { readStdin } = require('./lib/stdin.js');
const { isWindows } = require('./lib/platform.js');
const { isPilotLane } = require('./permission-denied.js');

const SEPARATORS = ['&&', '||', ';', '|', '&', '\n', '(', ')'];
const OPERATOR = /^(?:&&|\|\||&>>?|>>|>&|>\||<<<|<<-?|[<>;&|()\n])/;

const WRITES = new Set(['>', '>>', '>|', '&>', '&>>']);
const HEREDOC = new Set(['<<', '<<-', '<<<']);
const KEYWORDS = new Set(['!', 'if', 'then', 'elif', 'else', 'while', 'until', 'do']);
const PREFIXES = new Set(['command', 'env', 'exec', 'nohup', 'sudo', 'time']);

/** The index past the heredoc bodies starting at `i`, one per pending delimiter, in order (L5). */
function skipBodies(command, i, pending) {
  for (const { delim, tabs, quoted, at } of pending) {
    const start = i;
    for (;;) {
      if (i >= command.length) return start; // no terminator: scan its lines rather than hide them
      const nl = command.indexOf('\n', i);
      const stop = nl < 0 ? command.length : nl;
      const line = command.slice(i, stop).replace(/\r$/, '');
      i = stop + 1;
      if ((tabs ? line.replace(/^\t+/, '') : line) === delim) break;
    }
    at.body = command.slice(start, i);
    if (!quoted) at.subs.push(...bodySubs(at.body));
  }
  return i;
}

/** The tokens of the backticks whose script starts at `from`, one level of their escapes gone; `end` is the index past the closing one. */
function ticked(text, from) {
  let end = from;
  while (end < text.length && text[end] !== '`') end += text[end] === '\\' ? 2 : 1;
  const inner = tokens(text.slice(from, end).replace(/\\([\\`$"])/g, '$1'));
  return Object.assign(inner, { open: inner.open || end >= text.length, end: end + 1 });
}

/** The tokens of each `$(…)` and backtick pair that runs in the body of a heredoc whose delimiter is bare, where bash still expands them. */
function bodySubs(body) {
  const subs = [];
  for (let at = 0; at < body.length; at++) {
    if (body[at] === '\\') at++;
    else if (body[at] === '`') {
      subs.push(ticked(body, at + 1));
      at = subs[subs.length - 1].end - 1;
    }
  }
  for (let at = body.indexOf('$('); at >= 0;) {
    const escaped = /\\*$/.exec(body.slice(0, at))[0].length % 2 === 1;
    const inner = escaped || body[at + 2] === '(' ? null : tokens(body, at + 2);
    if (inner) subs.push(inner);
    at = body.indexOf('$(', inner ? inner.end : at + 2);
  }
  return subs;
}

/**
 * Shell words and operators, heredoc bodies dropped; a word is `lit` when no expansion or glob can change it. A word's
 * `subs` are the tokens of each `$(…)` in its double quotes. `open` is whether a quote never closes, so the rest may be
 * misread. With `from`, the script starts there and ends at the `)` of its `$(`, and `end` is the index past that.
 */
function tokens(command, from = null) {
  const out = [];
  const pending = [];
  let heredoc = null;
  let word = null;
  let lit = true;
  let subs = [];
  let quoted = false;
  let open = false;
  let depth = 0;
  const end = () => {
    if (word !== null) {
      out.push({ w: word, lit, subs });
      if (heredoc) pending.push({ delim: word, tabs: heredoc === '<<-', quoted, at: out[out.length - 1] });
      heredoc = null;
    }
    word = null; lit = true; subs = []; quoted = false;
  };
  let i = from || 0;
  while (i < command.length) {
    const c = command[i];
    if (c === "'") {
      const stop = command.indexOf("'", i + 1);
      word = (word || '') + command.slice(i + 1, stop < 0 ? command.length : stop);
      open = open || stop < 0;
      quoted = true;
      i = stop < 0 ? command.length : stop + 1;
    } else if (c === '"') {
      let j = i + 1;
      word = word || '';
      quoted = true;
      while (j < command.length && command[j] !== '"') {
        const start = j;
        if (command[j] === '\\' && j + 1 < command.length) { word += command[j + 1]; j += 2; continue; }
        if (command[j] === '$' || command[j] === '`') lit = false;
        if (command.startsWith('$(', j) && command[j + 2] !== '(') {
          const inner = tokens(command, j + 2); // its quotes, comments and heredocs are its own
          subs.push(inner);
          open = open || inner.open;
          j = inner.end;
        } else if (command[j] === '`') {
          const inner = ticked(command, j + 1);
          subs.push(inner);
          open = open || inner.open;
          j = inner.end;
        } else j++;
        word += command.slice(start, j);
      }
      open = open || j >= command.length;
      i = j + 1;
    } else if (c === '\\') {
      quoted = true;
      const joined = /^\\\r?\n/.exec(command.slice(i)); // a line continuation is nothing
      if (joined) i += joined[0].length;
      else { word = (word || '') + (command[i + 1] || ''); i += 2; }
    } else if (c === '`') {
      const inner = ticked(command, i + 1);
      subs.push(inner);
      word = (word || '') + command.slice(i, inner.end); // kept whole, so what follows stays in the same command
      lit = false;
      open = open || inner.open;
      i = inner.end;
    } else if (c === ' ' || c === '\t' || c === '\r') {
      end();
      i++;
    } else if (c === '#' && word === null) {
      const nl = command.indexOf('\n', i); // a comment runs to the end of its line
      i = nl < 0 ? command.length : nl;
    } else if (/^\$?\(\(/.test(command.slice(i, i + 3))) {
      const close = command.indexOf('))', i); // arithmetic: its `<<` is a shift, not a heredoc
      word = (word || '') + command.slice(i, close < 0 ? command.length : close + 2);
      lit = false;
      i = close < 0 ? command.length : close + 2;
    } else {
      const op = OPERATOR.exec(command.slice(i));
      if (op) {
        if (word !== null && /^\d+$/.test(word) && /[<>]/.test(op[0])) word = null; // an fd number
        end();
        i += op[0].length;
        if (op[0] === '(') depth++;
        if (op[0] === ')' && depth-- === 0 && from !== null) return Object.assign(out, { open, end: i });
        out.push({ op: op[0] });
        if (op[0] === '<<' || op[0] === '<<-') heredoc = op[0];
        if (op[0] === '\n') i = skipBodies(command, i, pending.splice(0));
      } else {
        if ('$`*?['.includes(c) || (c === '~' && word === null)) lit = false; // bash expands `~` only at a word's start
        word = (word || '') + c;
        i++;
      }
    }
  }
  end();
  return Object.assign(out, { open: open || from !== null, end: command.length });
}

/** Simple commands in order: their words, their redirections and the operator that ends each. */
function commands(toks) {
  const list = [];
  let cmd = { words: [], redirs: [] };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.op && SEPARATORS.includes(t.op)) { list.push({ ...cmd, sep: t.op }); cmd = { words: [], redirs: [] }; }
    else if (t.op) { if (toks[k + 1] && !toks[k + 1].op) cmd.redirs.push({ op: t.op, to: toks[++k] }); }
    else if (!(cmd.words.length === 0 && (t.w === '{' || t.w === '}'))) cmd.words.push(t);
  }
  list.push({ ...cmd, sep: '' });
  return list.filter((c) => c.words.length > 0);
}

/** The words from the program a simple command runs, past assignments, keywords and prefixes; none for `command -v`. */
function program(words) {
  let prefix = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i].w;
    if (/^\w+=/.test(w) || KEYWORDS.has(w)) continue;
    if (PREFIXES.has(w)) { prefix = w; continue; }
    if (!prefix || w[0] !== '-') return words.slice(i);
    if (prefix === 'command' && /^-[vV]$/.test(w)) return [];
    if ((prefix === 'sudo' && /^-[ugCDhpRrtTU]$/.test(w)) || (prefix === 'env' && /^(?:-[uCS]|--chdir)$/.test(w))) i++;
  }
  return [];
}

/** The file operands of a `sed` that edits in place, else none. */
function sedInPlaceFiles(words) {
  let inPlace = false;
  let script = false;
  let options = true;
  const files = [];
  for (let k = 1; k < words.length; k++) {
    const a = words[k].w;
    if (options && a === '--') options = false;
    else if (options && a.startsWith('--')) {
      if (/^--in-place(=|$)/.test(a)) inPlace = true;
      else if (/^--(expression|file|line-length)$/.test(a)) { script = script || a !== '--line-length'; k++; }
      else if (/^--(expression|file)=/.test(a)) script = true;
    } else if (options && a.length > 1 && a[0] === '-') {
      for (let j = 1; j < a.length; j++) {
        if (a[j] === 'i') { inPlace = true; break; }
        if ('efl'.includes(a[j])) { script = script || a[j] !== 'l'; if (j === a.length - 1) k++; break; }
      }
    } else if (!script) script = true;
    else files.push(words[k]);
  }
  return inPlace ? files : [];
}

/** What a simple command writes with bytes the shell typed (L3); a program's own output is not one. */
function shellWrites({ words, redirs }) {
  const args = program(words);
  if (args.length === 0) return [];
  const name = path.basename(args[0].w).replace(/\.exe$/, '');
  if (/^g?sed$/.test(name)) return sedInPlaceFiles(args).map((file) => ({ file, form: 'sed -i' }));
  const outs = redirs.filter((r) => WRITES.has(r.op) || (r.op === '>&' && !/^(\d+|-)$/.test(r.to.w))).map((r) => r.to);
  if (name === 'echo' || name === 'printf') return outs.map((file) => ({ file, form: 'echo' }));
  if (!redirs.some((r) => HEREDOC.has(r.op))) return [];
  if (name === 'cat') return outs.map((file) => ({ file, form: 'heredoc' }));
  if (name === 'tee') return outs.concat(args.slice(1).filter((a) => a.w[0] !== '-')).map((file) => ({ file, form: 'heredoc' }));
  return [];
}

/** The longest `timeout <n>` that bounds a wait, in seconds: 50 minutes (wait-deadlines A4). */
const MAX_WAIT_MINUTES = 50;
const LOOP_OPENERS = new Set(['until', 'while', 'for', 'select']);
const COMMAND_START = new Set(['do', 'then', 'else', 'elif', '!', '{', 'until', 'while', 'if', 'time']);
const SHELLS = /^(?:ba|da|z|k)?sh$/;

const baseName = (w) => path.basename(w).replace(/\.exe$/i, '');

/** For each token, whether it starts a command: the first, or one after a separator or a keyword that starts one. */
function commandStarts(toks) {
  const starts = [];
  toks.forEach((t, k) => {
    const prev = toks[k - 1];
    starts.push(!prev || (prev.op ? SEPARATORS.includes(prev.op) : COMMAND_START.has(prev.w) && starts[k - 1]));
  });
  return starts;
}

/** The first grep pattern or test operand of a loop's condition, else null. */
function markerOf(toks) {
  for (const { words } of commands(toks)) {
    const args = program(words);
    if (args.length === 0) continue;
    const name = baseName(args[0].w);
    if (/^(?:[ef]?grep|rg)$/.test(name)) {
      for (let k = 1; k < args.length; k++) {
        const a = args[k].w;
        if (a === '-e' || a === '--regexp') return args[k + 1] ? args[k + 1].w : null;
        if (a[0] !== '-') return a;
      }
    } else if (name === 'test' || name === '[' || name === '[[') {
      const operand = args.slice(1).find((a) => a.lit && !/^(?:-\w+|!|\]\]?|=+|!=)$/.test(a.w));
      if (operand) return operand.w;
    }
  }
  return null;
}

/** The seconds a `timeout` duration allows, else null; 0 never fires, so it is null too. */
function seconds(word) {
  const m = word.lit && /^(\d+(?:\.\d+)?)([smhd]?)$/.exec(word.w);
  const n = m ? Number(m[1]) * { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]] : 0;
  return n > 0 ? n : null;
}

/** The program words under a leading `timeout [options] <n>`, and whether that `timeout` is within A4. */
function underTimeout(words) {
  const args = program(words);
  if (args.length === 0 || baseName(args[0].w) !== 'timeout') return { args, bounded: false };
  let k = 1;
  for (; k < args.length && args[k].w[0] === '-'; k++) if (/^-[ks]$|^--(?:kill-after|signal)$/.test(args[k].w)) k++;
  const n = args[k] ? seconds(args[k]) : null;
  return { args: program(args.slice(k + 1)), bounded: n !== null && n <= MAX_WAIT_MINUTES * 60 };
}

/** Whether the simple command starting at token `k` runs `sleep`, past prefixes and a per-call `timeout <n>`. */
function runsSleep(toks, k) {
  const words = [];
  for (; k < toks.length && !toks[k].op; k++) words.push(toks[k]);
  const { args } = underTimeout(words);
  return args.length > 0 && baseName(args[0].w) === 'sleep';
}

/** The `-c` script of a shell a simple command runs, and whether a `timeout` within A4 bounds it. */
function shellScript(words) {
  const { args, bounded } = underTimeout(words);
  if (args.length === 0 || !SHELLS.test(baseName(args[0].w))) return null;
  let dashC = false;
  for (let k = 1; k < args.length; k++) {
    const a = args[k].w;
    if (/^[-+]O$|^[-+]o$/.test(a)) k++;
    else if (/^-[a-zA-Z]+$/.test(a)) dashC = dashC || a.includes('c');
    else if (a[0] !== '-' && a[0] !== '+') return dashC ? { script: a, bounded } : null;
  }
  return null;
}

/** Each until/while loop that sleeps, with its marker and the words of its condition, nested shells included. */
function waitLoops(command, depth = 0) {
  const toks = tokens(command);
  const found = [];
  const open = [];
  const starts = commandStarts(toks);
  toks.forEach((t, k) => {
    if (t.op || !starts[k]) return;
    if (LOOP_OPENERS.has(t.w)) open.push({ form: t.w, start: k, body: false, sleeps: false });
    else if (t.w === 'do') {
      const loop = open.length > 0 && open[open.length - 1];
      if (loop && !loop.body) { loop.body = true; loop.cond = toks.slice(loop.start + 1, k); }
    } else if (t.w === 'done') {
      const loop = open.pop();
      if (loop && loop.body && loop.sleeps && (loop.form === 'until' || loop.form === 'while')) found.push(loop);
    } else if (!(COMMAND_START.has(t.w) && toks[k + 1] && COMMAND_START.has(toks[k + 1].w)) && runsSleep(toks, k)) { // in a keyword run only the last keyword scans, else it is quadratic
      for (const loop of open) loop.sleeps = true;
    }
  });
  const waits = found.sort((a, b) => a.start - b.start).map((loop) => ({
    form: loop.form, marker: markerOf(loop.cond), reads: loop.cond.filter((c) => c.w).map((c) => c.w),
  }));
  if (depth < 3) {
    for (const { words } of commands(toks)) {
      const inner = shellScript(words);
      if (inner && !inner.bounded) waits.push(...waitLoops(inner.script, depth + 1));
    }
  }
  return waits;
}

/** Each until/while loop whose body sleeps with no `timeout <n>` of at most 50 minutes around it (wait-deadlines S2). */
function unboundedWaits(command) {
  return waitLoops(command).map(({ form, marker }) => ({ form, marker }));
}

/** The PreToolUse deny for an unbounded wait, else null; a tool call's own timeout is never a bound (L2). */
function waitDenial(command) {
  const waits = waitLoops(command);
  if (waits.length === 0) return null;
  const subagent = waits.some((w) => w.reads.some((r) => /\.output$/.test(r))); // Claude Code's background output file
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `A wait loop (${waits.map((w) => w.form).join(', ')}) that sleeps with no bound can wait ` +
        'forever and outlive you: the tool call\'s timeout stops applying once it is backgrounded. Wait on a file with ' +
        `\`pilot wait-for --file F --match RE --timeout M\` (M at most ${MAX_WAIT_MINUTES}); run a test suite with ` +
        'run_in_background, then end your turn in the main session, or as a subagent repeat a foreground ' +
        '`pilot wait-for … --timeout 2.5` until it ends; a counted retry goes as `for i in $(seq N); do …; done`. ' +
        (subagent ? 'A subagent reports by message, not its output file: end your turn. ' : '') +
        'This is not a blocked step: post nothing and carry on.',
    },
  };
}

/** A Git Bash `/c/...` path as `C:/...` on win32 (L5). */
function native(p) {
  const m = isWindows() && /^\/([a-zA-Z])(\/.*)?$/.exec(p);
  return m ? `${m[1].toUpperCase()}:${m[2] || '/'}` : p;
}

/** The absolute paths a command would write from the shell, with the form of each, resolved against `cwd` (L3, L5, L7). */
function writeTargets(command, cwd) {
  const targets = [];
  let base = cwd;
  commands(tokens(command)).forEach((cmd, n) => {
    const { words, sep } = cmd;
    if (words[0].w === 'cd') {
      const literal = n === 0 && sep === '&&' && words.length === 2 && words[1].lit;
      base = literal ? path.resolve(cwd, native(words[1].w)) : null;
      return;
    }
    for (const { file, form } of shellWrites(cmd)) {
      const p = native(file.w);
      if (!file.lit || p.startsWith('/dev/') || (!path.isAbsolute(p) && base === null)) continue;
      targets.push({ path: path.resolve(base || cwd, p), form });
    }
  });
  return targets;
}

/** The tracked subset of `paths`: one `git ls-files` per directory; a dir git errors on counts as untracked. */
function isTracked(paths) {
  const byDir = new Map();
  for (const p of paths) byDir.set(path.dirname(p), (byDir.get(path.dirname(p)) || []).concat(p));
  const tracked = [];
  for (const [dir, list] of byDir) {
    const names = list.map((p) => path.basename(p));
    let out;
    try {
      out = execFileSync('git', ['--literal-pathspecs', '-C', dir, 'ls-files', '-z', '--', ...names], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, windowsHide: true,
      });
    } catch (_err) {
      continue; // one missing or non-repo dir must not unguard the others (L4 per dir)
    }
    const listed = new Set(out.split('\0'));
    tracked.push(...list.filter((p) => listed.has(path.basename(p))));
  }
  return tracked;
}

const PERSONAL = path.join(__dirname, '..', 'scripts', 'personal.mjs');
/** How long the scans of one call may take, under the hook's own timeout: a killed hook would let the push run. */
const SCAN_MS = 45000;
/** The git verbs that move a branch, so the commits a later push in the same call sends are not there to read yet. */
const MOVES = new Set(['commit', 'merge', 'rebase', 'cherry-pick', 'revert', 'am', 'pull', 'reset', 'checkout', 'switch', 'update-ref']);
/** The `git branch` words that only list, and those of them under which a name is a filter, not a branch to write. */
const LISTS = /^(?:-[arlv]+|--(?:all|remotes|list|verbose|show-current|(?:contains|no-contains|merged|no-merged|points-at|sort|format)(?:=.*)?))$/;
const FILTERS = /^(?:-l|--(?:list|contains|no-contains|merged|no-merged|points-at)(?:=.*)?)$/;

/** Whether `git <verb> <operands>` may move a branch; a `branch` or `fetch` this cannot read counts as one that does. */
function movesBranch(verb, operands) {
  if (verb !== 'branch' && verb !== 'fetch') return MOVES.has(verb);
  if (operands.some(({ lit }) => !lit)) return true;
  const words = operands.map(({ w }) => w);
  if (verb === 'fetch') return words.some((w) => /^--(?:refmap|stdin)/.test(w)) || words.filter((w) => w[0] !== '-').slice(1).some((w) => /:(?!$|refs\/remotes\/)/.test(w));
  const names = words.filter((w) => w[0] !== '-');
  return words.some((w) => w[0] === '-' && !LISTS.test(w)) || (names.length > 0 && !words.some((w) => FILTERS.test(w)));
}
const UNKNOWN_DIR = 'its folder is not written out: use `git -C <folder> push`';

/** Whether a simple command's words, or the text it is fed, name a push. */
const namesPush = ({ words, redirs }) => /\bgit(?:\.exe)?["']?\s[^]*\bpush\b/.test([...words.map(({ w }) => w), ...redirs.map(({ op, to }) => to.body || (op === '<<<' ? to.w : ''))].join(' '));

/** The verb a simple command gives git, its operands, and the folder it runs in, null when that is not written out. */
function gitCall(args, base) {
  let dir = base;
  let k = 1;
  for (; k < args.length && args[k].w[0] === '-'; k++) {
    const option = args[k].w;
    if (option === '-C') {
      const to = args[++k];
      const target = to && to.lit ? native(to.w) : null;
      dir = target === null || (dir === null && !path.isAbsolute(target)) ? null : path.resolve(dir || '/', target);
    } else if (/^--(?:git-dir|work-tree)(?:=|$)/.test(option)) {
      dir = null;
      if (!option.includes('=')) k++;
    } else if (option === '-c' || option === '--namespace' || option === '--exec-path') k++;
  }
  return { verb: args[k] && args[k].w, operands: args.slice(k + 1), dir };
}

/** What `git push <operands>` sends: `{ remote, sources }`, a `why` when that cannot be told, or null for nothing. */
function sentBy(operands) {
  const names = [];
  let repo = false;
  for (let k = 0; k < operands.length; k++) {
    const w = operands[k].w;
    if (/^--repo(?:=|$)/.test(w)) repo = true;
    if (/^(?:-o|--push-option|--receive-pack|--exec|--repo)$/.test(w)) {
      // An empty `$E` leaves no word, so git would take the next one, a flag read here, as the value.
      if (operands[++k] && !operands[k].lit) return { why: "an option's value is not written out: write it out" };
    } else if (/^(?:--delete|--dry-run|-[fquv46]*[dn][a-z]*)$/.test(w)) return null;
    else if (/^--(?:all|branches|mirror|tags|follow-tags)$/.test(w)) return { why: `${w} names no branch: push each branch by name` };
    else if (w[0] !== '-') names.push(operands[k]);
  }
  if (repo) return { why: 'name its remote as `git push <remote> <branch>`' };
  const [remote, ...refspecs] = names;
  const sources = [];
  for (const { w, lit } of refspecs) {
    if (/^\+?:$/.test(w)) return { why: `${w} names no branch: push each branch by name` };
    const source = w.replace(/^\+/, '').split(':')[0];
    if (!lit && /[$`*?[]/.test(source)) return { why: 'its branch is not written out: write the branch out, or push HEAD' };
    if (source !== '') sources.push(source);
  }
  if (refspecs.length > 0 && sources.length === 0) return null; // `:branch` only deletes
  return { remote: remote && remote.w, sources: sources.length > 0 ? sources : ['HEAD'] };
}

/** Each `git push` the script `command` would run, as `pushesIn` answers them; one refused where a quote hides what runs. */
function pushes(command, cwd, state = { moved: false }, depth = 0) {
  const toks = tokens(command);
  if (toks.open && command.includes('push')) return [{ why: 'a quote or a `$(` in it does not close, as this check reads it: push in a call of its own' }];
  return pushesIn(toks, cwd, state, depth);
}

/** Each `git push` in `toks`: where, and what it sends, or `why` that cannot be told; nested shells and `$(…)` included. `allows` is a lane allowing a text itself. */
function pushesIn(toks, cwd, state, depth) {
  const found = [];
  let base = cwd;
  let changed = false;
  let piped = false; // whether the command before names a push and is piped into this one
  for (const cmd of commands(toks)) {
    const { words, redirs, sep } = cmd;
    for (const { subs } of [...words, ...redirs.map((redir) => redir.to)]) for (const sub of subs) found.push(...pushesIn(sub, base, state, depth));
    const { args } = underTimeout(words);
    const name = args.length > 0 ? baseName(args[0].w) : '';
    const inner = depth < 3 ? shellScript(words) : null;
    if (words.some(({ w }) => /^GIT_DIR=/.test(w))) state.elsewhere = true; // before the command, or exported for a later one
    const from = words.slice(0, words.length - args.length).some(({ w }) => /^(?:-C|--chdir)/.test(w)) ? null : base; // `env -C`
    if (inner) found.push(...pushes(inner.script, from, state, depth + 1));
    else if ((name === 'eval' || SHELLS.test(name) || (name === 'xargs' && args.some(({ w }) => baseName(w) === 'git' || SHELLS.test(baseName(w))))) && (namesPush(cmd) || (piped && SHELLS.test(name)))) found.push({ why: `${name} runs it from a text this check does not read: run \`git push\` itself` });
    else if (name === 'cd' || name === 'pushd' || name === 'popd') {
      const target = args.length === 2 && args[1].lit && args[1].w !== '-' ? native(args[1].w) : null;
      base = target === null || (base === null && !path.isAbsolute(target)) ? null : path.resolve(base || '/', target);
      changed = true;
    } else if (name === 'git') {
      const { verb, operands, dir: named } = gitCall(args, from);
      const dir = state.elsewhere ? null : named;
      if (movesBranch(verb, operands)) state.moved = true;
      if (verb === 'config' && operands.some(({ w }) => /^pilot\.allow-text(?:=|$)/i.test(w))) found.push({ allows: true });
      const sent = verb === 'push' ? sentBy(operands) : null;
      if (sent && state.moved) found.push({ why: 'the same call moves the branch first, so its commits are not there to read yet: push in a call of its own' });
      else if (sent) found.push(dir === null && !sent.why ? { why: UNKNOWN_DIR } : { dir, ...sent });
    }
    piped = sep === '|' && namesPush(cmd);
    if (sep === ')' && changed) base = null; // a subshell's `cd` ends with it
  }
  return found;
}

/** What `git push` with no remote named pushes to, by git's own rules; origin when git names none. Throws when git cannot say. */
function pushRemote(dir) {
  const asked = (args) => {
    const { error, status, stdout, stderr } = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 3000, windowsHide: true });
    if (error || (status !== 0 && status !== 1)) throw new Error(`its remote could not be read: ${error ? error.message : String(stderr).trim().split('\n')[0]}`);
    return stdout.trim(); // 1: a detached HEAD, or no such branch
  };
  const branch = asked(['symbolic-ref', '-q', 'HEAD']);
  return (branch && asked(['for-each-ref', '--format=%(push:remotename)', branch])) || 'origin';
}

/** Why one push is refused: the personal text it holds, by place, or that it could not be read; null when it is clean. */
function pushRefusal({ dir, remote, sources, why, allows }, until) {
  if (allows) return 'Only the user may allow a personal text, by running `git config pilot.allow-text` themselves: take the text out, or tell them where it is. ';
  if (why) return `This push could not be checked for personal text: ${why}. `;
  const from = `${remote || pushRemote(dir)}/*`; // only what that remote holds is old: nothing, for a path or a URL
  for (const source of sources) {
    const run = spawnSync(process.execPath, [PERSONAL, from, source], { cwd: dir, encoding: 'utf8', timeout: Math.max(1, until - Date.now()), windowsHide: true });
    if (run.status === 1 && run.stdout) {
      return `This push holds personal text:\n${run.stdout}Each is in a commit not pushed yet: change that commit, since a later one that takes the line out still sends it. `;
    }
    if (run.status !== 0) {
      const said = run.error ? run.error.message : String(run.stderr).trim().split('\n')[0];
      return `This push could not be checked for personal text, ${source} could not be read: ${said || 'the scan stopped'}. `;
    }
  }
  return null;
}

/** The PreToolUse deny for a push that holds personal text or cannot be read, else null (private-run-files L8). */
function pushDenial(command, cwd) {
  let refusal = null;
  try {
    const until = Date.now() + SCAN_MS;
    for (const push of pushes(command, cwd)) refusal = refusal || pushRefusal(push, until);
  } catch (err) {
    refusal = `This push could not be checked for personal text: ${err.message}. `;
  }
  return refusal && {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: refusal + 'This is not a blocked step: post nothing, put it right and push again.',
    },
  };
}

/** The PreToolUse deny for a pilot lane's shell edit of a tracked file, its unbounded wait or its unread push, else null (all but the push fail open). */
function decide(payload, deps) {
  try {
    if (!payload || typeof payload !== 'object' || !isPilotLane(payload)) return null;
    const command = payload.tool_input && payload.tool_input.command;
    if (typeof command !== 'string') return null;
    const wait = waitDenial(command);
    if (wait) return wait;
    const cwd = typeof payload.cwd === 'string' ? payload.cwd : process.cwd();
    const push = pushDenial(command, cwd);
    if (push) return push;
    const targets = writeTargets(command, cwd);
    if (targets.length === 0) return null;
    const tracked = ((deps && deps.isTracked) || isTracked)([...new Set(targets.map((t) => t.path))]);
    if (tracked.length === 0) return null;
    const forms = [...new Set(targets.filter((t) => tracked.includes(t.path)).map((t) => t.form))].join(', ');
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `A shell edit (${forms}) of the tracked file ${tracked.join(', ')} is not allowed: ` +
          'it mangles escapes and line endings. Redo the change with the Edit or Write tool. ' +
          'This is not a blocked step: post nothing and ask no one, make the edit with Edit or Write and carry on.',
      },
    };
  } catch (_err) {
    return null;
  }
}

async function main() {
  let output = null;
  try {
    output = decide(JSON.parse(await readStdin()));
  } catch (_err) {
    // An unreadable payload lets the call run (L4).
  }
  if (output) process.stdout.write(JSON.stringify(output));
  process.exitCode = 0;
}

module.exports = { decide, writeTargets, isTracked, unboundedWaits, SCAN_MS };

if (require.main === module) {
  main();
}
