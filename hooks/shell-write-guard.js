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
 * What a push sends is read by git itself (`push-check.js`). Here, in Bash and PowerShell, a `git push` whose own words
 * would skip that check is refused, and so is one from where git would not run it (push-check spec 8, 9, 11).
 */

'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { readStdin } = require('./lib/stdin.js');
const { isWindows } = require('./lib/platform.js');
const { isPilotLane } = require('./permission-denied.js');
const { hasPushCheck, pushCheckGap } = require('./push-check.js');

const SEPARATORS = ['&&', '||', ';', '|', '&', '\n', '(', ')'];
const OPERATOR = /^(?:&&|\|\||&>>?|>>|>&|>\||<<<|<<-?|[<>;&|()\n])/;

const WRITES = new Set(['>', '>>', '>|', '&>', '&>>']);
const HEREDOC = new Set(['<<', '<<-', '<<<']);
const KEYWORDS = new Set(['!', 'if', 'then', 'elif', 'else', 'while', 'until', 'do']);
const PREFIXES = new Set(['command', 'env', 'exec', 'nohup', 'sudo', 'time']);

/** The index past the heredoc bodies starting at `i`, one per pending delimiter, in order (L5). */
function skipBodies(command, i, pending) {
  for (const { delim, tabs } of pending) {
    const start = i;
    for (;;) {
      if (i >= command.length) return start; // no terminator: scan its lines rather than hide them
      const nl = command.indexOf('\n', i);
      const stop = nl < 0 ? command.length : nl;
      const line = command.slice(i, stop).replace(/\r$/, '');
      i = stop + 1;
      if ((tabs ? line.replace(/^\t+/, '') : line) === delim) break;
    }
  }
  return i;
}

/** The index past the closing backtick of the pair whose script starts at `from`. */
function ticked(text, from) {
  let end = from;
  while (end < text.length && text[end] !== '`') end += text[end] === '\\' ? 2 : 1;
  return end + 1;
}

/**
 * Shell words and operators, heredoc bodies dropped; a word is `lit` when no expansion or glob can change it.
 * With `from`, the script starts there and ends at the `)` of its `$(`, and `end` is the index past that.
 */
function tokens(command, from = null) {
  const out = [];
  const pending = [];
  let i = from || 0;
  let heredoc = null;
  let word = null;
  let lit = true;
  let depth = 0;
  const end = () => {
    if (word !== null) {
      out.push({ w: word, lit });
      if (heredoc) pending.push({ delim: word, tabs: heredoc === '<<-' });
      heredoc = null;
    }
    word = null; lit = true;
  };
  while (i < command.length) {
    const c = command[i];
    const ansi = c === '$' && /^\$'(?:\\[^]|[^'\\])*'/.exec(command.slice(i)); // `$'don\'t'`, whose `\'` ends nothing
    if (ansi) {
      word = (word || '') + ansi[0];
      lit = false;
      i += ansi[0].length;
    } else if (c === "'") {
      const stop = command.indexOf("'", i + 1);
      word = (word || '') + command.slice(i + 1, stop < 0 ? command.length : stop);
      i = stop < 0 ? command.length : stop + 1;
    } else if (c === '"') {
      let j = i + 1;
      word = word || '';
      while (j < command.length && command[j] !== '"') {
        const start = j;
        if (command[j] === '\\' && j + 1 < command.length) { word += command[j + 1]; j += 2; continue; }
        if (command[j] === '$' || command[j] === '`') lit = false;
        if (command.startsWith('$(', j) && command[j + 2] !== '(') {
          j = tokens(command, j + 2).end; // its quotes, comments and heredocs are its own
        } else if (command[j] === '`') j = ticked(command, j + 1);
        else j++;
        word += command.slice(start, j);
      }
      i = j + 1;
    } else if (c === '\\') {
      const joined = /^\\\r?\n/.exec(command.slice(i)); // a line continuation is nothing
      if (joined) i += joined[0].length;
      else { word = (word || '') + (command[i + 1] || ''); i += 2; }
    } else if (c === '`') {
      const stop = ticked(command, i + 1);
      word = (word || '') + command.slice(i, stop); // kept whole, so what follows stays in the same command
      lit = false;
      i = stop;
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
        if (op[0] === ')' && depth-- === 0 && from !== null) return Object.assign(out, { end: i });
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
  return Object.assign(out, { end: command.length });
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

/** The PreToolUse deny that says `reason`. */
const denied = (reason) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });

/** The PreToolUse deny for an unbounded wait, else null; a tool call's own timeout is never a bound (L2). */
function waitDenial(command) {
  const waits = waitLoops(command);
  if (waits.length === 0) return null;
  const subagent = waits.some((w) => w.reads.some((r) => /\.output$/.test(r))); // Claude Code's background output file
  return denied(`A wait loop (${waits.map((w) => w.form).join(', ')}) that sleeps with no bound can wait ` +
    'forever and outlive you: the tool call\'s timeout stops applying once it is backgrounded. Wait on a file with ' +
    `\`pilot wait-for --file F --match RE --timeout M\` (M at most ${MAX_WAIT_MINUTES}); run a test suite with ` +
    'run_in_background, then end your turn in the main session, or as a subagent repeat a foreground ' +
    '`pilot wait-for … --timeout 2.5` until it ends; a counted retry goes as `for i in $(seq N); do …; done`. ' +
    (subagent ? 'A subagent reports by message, not its output file: end your turn. ' : '') +
    'This is not a blocked step: post nothing and carry on.');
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

/** Whether a word names one of git's environment settings, which carry the push check. */
const GIT_SETTING = /^(?:\$\{?)?(?:env:\/?)?GIT_CONFIG/i;
/** The commands, of either shell, that set or drop a variable. */
const SETS_VARIABLE = /^(?:export|unset|declare|typeset|(?:set|new|remove|clear)-item|si|ni|ri|rm|del|cli|set-content|sc)$/i;
/** `--no-verify`, or a short form git may take for it. */
const skipsCheck = (w) => w.startsWith('--no-v') && '--no-verify'.startsWith(w);

/** The verb a simple command gives git, its operands, its `-c` settings, and the folder a literal `-C` names, else `cwd`. */
function gitCall(args, cwd) {
  const settings = [];
  let dir = cwd;
  let k = 1;
  for (; k < args.length && args[k].w[0] === '-'; k++) {
    const option = args[k].w;
    if (/^--config-env=/.test(option)) settings.push(option.slice(13));
    else if (/^(?:-C|-c|--config-env|--git-dir|--work-tree|--namespace)$/.test(option) && args[++k]) {
      if (option === '-C' && args[k].lit) dir = path.resolve(dir, native(args[k].w));
      if (option === '-c' || option === '--config-env') settings.push(args[k].w);
    }
  }
  return { verb: args[k] && args[k].w, operands: args.slice(k + 1), settings, dir };
}

/** The folder a `cd`, `pushd` or `Set-Location` written out leaves the next command in, else `cwd`. */
function folderAfter({ words, sep }, cwd) {
  const [name, ...rest] = words;
  if (!/^(?:cd|pushd|set-location)$/i.test(name.w) || !['&&', ';', '\n'].includes(sep)) return cwd;
  const to = /^-(?:literal)?path$/i.test(rest[0]?.w) ? rest.slice(1) : rest;
  return to.length === 1 && to[0].lit ? path.resolve(cwd, native(to[0].w)) : cwd;
}

/** Whether what stands before the program a simple command runs changes git's environment settings, or drops the environment for it. */
function runsWithoutSetting(words, args) {
  const before = words.slice(0, words.length - args.length).map(({ w }) => w);
  return before.some((w, k) => GIT_SETTING.test(w) || w === 'sudo' || (/^(?:-i|-|--ignore-environment)$/.test(w) && before.slice(0, k).includes('env')));
}

/** Whether a simple command sets, drops or clears git's environment settings for those after it. */
function setsGitSetting(words, args) {
  if (args.length === 0) return words.some(({ w }) => GIT_SETTING.test(w));
  return /^(?:\$\{?env:GIT_CONFIG|\[(?:System\.)?Environment\]::SetEnvironmentVariable)/i.test(args[0].w) || (SETS_VARIABLE.test(args[0].w) && args.some(({ w }) => GIT_SETTING.test(w)));
}

/** What PowerShell writes otherwise than Bash: a here-string, a comment, each kind of string, then the characters that mean something else. */
const POWERSHELL = /@(['"])[ \t]*\r?\n(?:[^]*?\r?\n)?\1@|<#[^]*?#>|(?<![^\s;(){}|&])#.*|'(?:[^']|'')*'|"(?:`[^]|""|[^"`])*"|`(?:\r?\n|[^])|\$\{[^}]*\}|\$\w+\s*=(?!=)|[\\{}(]/g;

/** `script` of PowerShell as the splitter can read it, in one pass, so a quote inside a string or a comment opens nothing. */
const fromPowerShell = (script) => script.replace(POWERSHELL, (part) => {
  if (part[0] === '@') return "''";
  if (part[0] === "'") return `'${part.slice(1, -1).replace(/''/g, '_').replace(/\\/g, '/')}'`; // a backtick is a plain character here
  if (part[0] === '"') return `"${part.slice(1, -1).replace(/`[^]|""/g, '_').replace(/\\/g, '/')}"`;
  if (part[0] === '`') return part.endsWith('\n') ? ' ' : '_';
  if (part[0] === '{' || part[0] === '}') return ';'; // a block's braces separate commands
  if (part === '(') return '( '; // two in a row are no arithmetic
  if (part === '\\') return '/';
  return part.startsWith('${') ? part : ' '; // a comment and `$out =` say nothing
});

/** Why a call's `git push` is refused by its words, or because git would not run the check there; null for neither (push-check spec 8, 9, 11). */
function pushRefusal(script, cwd, powershell, depth = 0, changed = false) {
  const dirs = [];
  let here = cwd;
  let changes = changed; // what a script inside another inherits
  let skips = false;
  for (const cmd of commands(tokens(powershell ? fromPowerShell(script) : script))) {
    const { words } = cmd;
    here = folderAfter(cmd, here);
    const { args } = underTimeout(words);
    if (setsGitSetting(words, args)) changes = true;
    const drops = runsWithoutSetting(words, args);
    const inner = depth < 3 ? shellScript(words) : null;
    const refused = inner && pushRefusal(inner.script, here, false, depth + 1, changes || drops);
    if (refused) return refused;
    if (args.length === 0 || baseName(args[0].w) !== 'git') continue;
    const { verb, operands, settings, dir } = gitCall(args, here);
    if (verb === 'config' && operands.some(({ w }) => /^pilot\.allow-text(?:=|$)/i.test(w))) {
      return 'Only the user may allow a personal text, by running `git config pilot.allow-text` themselves: take the text out, or tell them where it is. ';
    }
    if ([...settings, ...(verb === 'config' ? operands.map(({ w }) => w) : [])].some((w) => /^hook\./i.test(w))) changes = true;
    if (verb !== 'push') continue;
    if (drops) changes = true;
    dirs.push(fs.existsSync(dir) ? dir : cwd); // one the call itself makes is not there yet
    if (operands.some(({ w }) => skipsCheck(w))) skips = true;
  }
  if (dirs.length === 0) return null;
  if (changes) return "This call changes git's `hook.*` or `GIT_CONFIG_*` settings beside a push, or drops them (`sudo`, `env -i`), and they carry pilot's check for personal text: push without that. ";
  if (skips) return "`--no-verify` skips pilot's check for personal text too. To skip only the repository's own push hook, repeat the push from the same folder without it, as `git -c core.hooksPath=/dev/null push …`. ";
  const gap = dirs.map((dir) => pushCheckGap(dir)).find(Boolean);
  return gap ? `Nothing pushed: ${gap} ` : null;
}

/** The PreToolUse deny for a push git would send unread, else null. */
function pushDenial(command, cwd, powershell) {
  let refusal;
  try {
    refusal = pushRefusal(command, cwd, powershell);
  } catch (err) {
    refusal = `This call could not be read for a push that skips pilot's check: ${err.message}. `;
  }
  return refusal && denied(`${refusal}This is not a blocked step: post nothing, put it right and push again.`);
}

/** Whether a call is a helper's in a pilot session, `Explore` say: the session holds the check's setting, or was started as the pilot by hand. */
const isPilotHelper = (payload) => Boolean(payload.agent_id) && (hasPushCheck(process.env) || isPilotLane({ agent_type: process.env.CLAUDE_CODE_AGENT }));

/** The PreToolUse deny for a pilot lane's shell edit of a tracked file, its unbounded wait or a push git would not check, else null (all but the push fail open). PowerShell and a pilot session's other helpers get the push rules only. */
function decide(payload, deps) {
  try {
    if (!payload || typeof payload !== 'object') return null;
    const lane = isPilotLane(payload);
    if (!lane && !isPilotHelper(payload)) return null;
    const command = payload.tool_input && payload.tool_input.command;
    if (typeof command !== 'string') return null;
    const cwd = typeof payload.cwd === 'string' ? payload.cwd : process.cwd();
    const powershell = payload.tool_name === 'PowerShell';
    const pushOnly = powershell || !lane;
    const denial = (!pushOnly && waitDenial(command)) || pushDenial(command, cwd, powershell);
    if (denial || pushOnly) return denial;
    const targets = writeTargets(command, cwd);
    if (targets.length === 0) return null;
    const tracked = ((deps && deps.isTracked) || isTracked)([...new Set(targets.map((t) => t.path))]);
    if (tracked.length === 0) return null;
    const forms = [...new Set(targets.filter((t) => tracked.includes(t.path)).map((t) => t.form))].join(', ');
    return denied(`A shell edit (${forms}) of the tracked file ${tracked.join(', ')} is not allowed: ` +
      'it mangles escapes and line endings. Redo the change with the Edit or Write tool. ' +
      'This is not a blocked step: post nothing and ask no one, make the edit with Edit or Write and carry on.');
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

module.exports = { decide, writeTargets, isTracked, unboundedWaits };

if (require.main === module) {
  main();
}
