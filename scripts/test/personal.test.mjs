// private-run-files S6, spec 5: a user folder, a temp folder or a real address in what a push or a PR carries is
// named by its place, never by its text. Every name and address here is made up, and each is built from parts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostFor } from '../../deck/host.mjs';
import { personalHits, refusal, scanRange } from '../personal.mjs';

const SCRIPT = fileURLToPath(new URL('../personal.mjs', import.meta.url));
const NAME = 'marwick';
const at = (user, domain) => [user, domain].join('@');
const ADDRESS = at('t.marwick', 'quillfen-post.net');
const FOLDER = ['C:', 'Users', NAME].join('\\');
const TEMP = [FOLDER, 'AppData', 'Local', 'Temp', 'run-1'].join('\\');
/** The three kinds of personal text, by the name a refusal gives each. */
const KINDS = [['user folder', `${FOLDER}\\notes`], ['temp folder', TEMP], ['email address', ADDRESS]];

/** On a CI machine the home folder is the runner's own, a placeholder. */
const PLACEHOLDER_HOME = /^(?:runner|runneradmin|root)$/.test(path.basename(os.homedir()));

const git = (cwd,...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();

/** A temp repository with one commit, its committer an example address; answers its folder and a committer. */
function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'T');
  git(dir, 'config', 'user.email', 't@example.com');
  const commit = (files, message) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
      git(dir, 'add', '--', name);
    }
    git(dir, 'commit', '-q', '--allow-empty', '-m', message);
    return git(dir, 'rev-parse', 'HEAD');
  };
  return { dir, commit, base: commit({ 'README.md': 'one\ntwo\n' }, 'start') };
}

for (const [what, text] of KINDS) {
  test(`nine refusals: a ${what} in a file`, (t) => {
    const { dir, commit, base } = makeRepo(t);
    commit({ 'docs/a note.md': `first\nsee ${text} now\n` }, 'add a note');
    assert.deepEqual(scanRange(dir, base, 'HEAD'), [{ file: 'docs/a note.md', line: 2, what }]);
  });

  test(`nine refusals: a ${what} in a commit message`, (t) => {
    const { dir, commit, base } = makeRepo(t);
    const sha = commit({}, `subject\n\nseen in ${text}`);
    assert.deepEqual(scanRange(dir, base, 'HEAD'), [{ commit: sha, line: 3, what }]);
  });

  test(`nine refusals: a ${what} in a PR`, (t) => {
    const { dir } = makeRepo(t);
    const host = hostFor(dir, { run: () => assert.fail('nothing is sent') });
    const refused = (send, place) => assert.throws(send, (err) => {
      assert.ok(err.message.includes(`${place} ${what}`), err.message);
      assert.ok(!err.message.includes(NAME), 'the text itself is not repeated');
      assert.match(err.message, /^[^\n]*pilot\.allow-text/, 'on the first line, all a caller prints');
      return true;
    });
    const body = `fine\n${text}`;
    refused(() => host.open({ base: 'main', head: 'feat/x', title: 'T', body }), 'body:2');
    refused(() => host.open({ base: 'main', head: 'feat/x', title: text, body: 'fine' }), 'title:1');
    refused(() => host.edit(7, { body }), 'body:2');
    refused(() => host.comment(7, body), 'comment:2');
    refused(() => host.upsertComment(7, '<!-- m -->', body), 'comment:2');
  });
}

const ME = { names: [NAME], emails: [ADDRESS] };
const kinds = (text, kind = 'prose', allowed = []) => personalHits(text, { kind, me: ME, allowed }).map(({ what }) => what);

test('examples pass: placeholder and runner names, example domains and noreply addresses', () => {
  const people = ['x', 'u', 'me', 'you', 'user', 'username', 'YourName', 'name', 'runner', 'runneradmin', 'RUNNER~1', 'Public', '<name>', '%USERNAME%', '$USER', '...', '*'];
  const starts = ['C:\\Users\\', 'C:\\\\Users\\\\', 'C:/Users/', '/c/Users/', '/Users/', '/home/'];
  for (const start of starts) for (const name of people) assert.deepEqual(kinds(`at ${start}${name}/work`), [], start + name);
  const passing = [at('a.person', 'example.com'), at('a', 'mail.example.org'), at('a', 'host.test'), at('a', 'x.invalid'),
    at('noreply', 'anthropic.com'), at('1+someone', 'users.noreply.github.com'), at('no-reply', 'quillfen-post.net'),
    at('git', 'github.com:o/r.git'), at('pilot', '0.9.20'), at('T', 'localhost'), '@scope/package'];
  for (const text of passing) assert.deepEqual(kinds(`by ${text}, today`), [], text);
  for (const text of ['/tmp/pilot-1/x', 'https://site.dev/Users/list', 'src/home/page', '~/notes', 'GET /users/12', '/users/oletta/x']) assert.deepEqual(kinds(text), [], text);
});

test("code is held to the user's own folder and address", (t) => {
  const code = (text) => kinds(text, 'code');
  const own = [FOLDER, FOLDER.replaceAll('\\', '\\\\'), `C:/Users/${NAME}`, `/c/Users/${NAME}`, `/c/users/${NAME}`, `/mnt/c/users/${NAME}`, `/home/${NAME}`, `C:/users/${NAME.toUpperCase()}`,
    ['C-', 'Users', NAME, 'Projects'].join('-')];
  for (const spelling of own) assert.deepEqual(code(`const dir = '${spelling}/notes';`), ['user folder'], spelling);
  assert.deepEqual(code(`open('${TEMP.replaceAll('\\', '/')}')`), ['temp folder']);
  assert.deepEqual(code(`mail('${ADDRESS.toUpperCase()}')`), ['email address']);

  for (const other of ['oletta', `${NAME}son`, `${NAME}-b`, `${NAME}.b`]) assert.deepEqual(code(`const dir = 'C:/Users/${other}/notes';`), [], other);
  assert.deepEqual(code(`mail('${at('oletta', 'quillfen-post.net')}')`), []);
  // A home folder whose name has a space, in a path and in a project folder's flat spelling.
  const spaced = { kind: 'code', me: { names: ['Ola Marwick'], emails: [] }, allowed: [] };
  assert.equal(personalHits(['C:', 'Users', 'Ola Marwick', 'x'].join('/'), spaced).length, 1);
  assert.equal(personalHits(['C-', 'Users', 'Ola', 'Marwick', 'x'].join('-'), spaced).length, 1);
});

test("a range reads the kind from a file's name, and the user's own from the home folder and git", (t) => {
  const { dir, commit, base } = makeRepo(t);
  const home = ['C:', 'Users', path.basename(os.homedir())].join('/');
  git(dir, 'config', 'user.email', ADDRESS);
  commit({ 'a.mjs': `'C:/Users/oletta'\n'${home}'\n'${ADDRESS}'\n`, 'b.md': 'C:/Users/oletta\n' }, 'add both');
  const ownFolder = PLACEHOLDER_HOME ? [] : [{ file: 'a.mjs', line: 2, what: 'user folder' }];
  assert.deepEqual(scanRange(dir, base, 'HEAD'), [...ownFolder, { file: 'a.mjs', line: 3, what: 'email address' }, { file: 'b.md', line: 1, what: 'user folder' }]);
});

test('old text never blocks', (t) => {
  const { dir, commit } = makeRepo(t);
  const old = Array.from({ length: 12 }, (_, at) => `line ${at}`).concat(FOLDER).join('\n');
  const base = commit({ 'old.md': `${old}\nend\n` }, `an old message with ${ADDRESS}`);
  commit({ 'old.md': `new first\n${old}\nnew end\n` }, 'edit round the old line');
  git(dir, 'mv', 'old.md', 'moved.md');
  commit({}, 'move the file');
  assert.deepEqual(scanRange(dir, base, 'HEAD'), []);

  // What the remote already holds is old too, on a branch it has never seen.
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  commit({ 'new.md': `${FOLDER}\n` }, 'new');
  assert.deepEqual(scanRange(dir, 'origin/*', 'HEAD'), [{ file: 'new.md', line: 1, what: 'user folder' }]);
});

test("an old-style run's own folder finishes the old way, once a remote holds its marker", (t) => {
  const { dir, commit, base } = makeRepo(t);
  const note = `${FOLDER}\n`;
  const design = (name) => ({ file: `docs/design/${name}`, line: 1, what: 'user folder' });
  // New in the push itself, the marker exempts nothing.
  commit({ 'docs/design/ran/run.json': '{}\n', 'docs/design/ran/notes.md': note, 'docs/design/planned/architecture.md': note }, 'two old-style runs');
  assert.deepEqual(scanRange(dir, base, 'HEAD'), [design('planned/architecture.md'), design('ran/notes.md')]);
  git(dir, 'update-ref', 'refs/remotes/origin/feat/ran', 'HEAD');
  git(dir, 'update-ref', 'refs/remotes/origin/main', base);
  assert.deepEqual(scanRange(dir, base, 'HEAD'), [], 'one of its branches is enough');
  const sha = commit({ 'docs/design/other/notes.md': note, 'docs/design/loose.md': note }, `other documents, from ${FOLDER}`);
  assert.deepEqual(scanRange(dir, base, 'HEAD'), [{ commit: sha, line: 1, what: 'user folder' },
    { file: 'docs/design/loose.md', line: 1, what: 'user folder' }, { file: 'docs/design/other/notes.md', line: 1, what: 'user folder' }]);
});

test("an old-style run's first push to a second remote passes on origin's marker, its message is still read", (t) => {
  const { dir, commit, base } = makeRepo(t);
  commit({ 'docs/design/ran/run.json': '{}\n' }, 'the run starts');
  git(dir, 'update-ref', 'refs/remotes/fork/main', base);
  const sha = commit({ 'docs/design/ran/notes.md': `${FOLDER}\n` }, `notes, from ${FOLDER}`);
  const message = { commit: sha, line: 1, what: 'user folder' };
  const toFork = () => scanRange(dir, base, 'HEAD', { remote: 'fork' });
  assert.deepEqual(toFork(), [message, { file: 'docs/design/ran/notes.md', line: 1, what: 'user folder' }], 'no remote holds the marker');
  git(dir, 'update-ref', 'refs/remotes/origin/feat/ran', 'HEAD');
  assert.deepEqual(toFork(), [message]);
});

test('a marker since removed from the remote exempts nothing', (t) => {
  const { dir, commit, base } = makeRepo(t);
  commit({ 'docs/design/ran/run.json': '{}\n' }, 'the run starts');
  git(dir, 'rm', '-q', 'docs/design/ran/run.json');
  commit({}, 'its folder is gone');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  commit({ 'docs/design/ran/run.json': '{}\n', 'docs/design/ran/notes.md': `${FOLDER}\n` }, 'back again');
  assert.deepEqual(scanRange(dir, base, 'HEAD'), [{ file: 'docs/design/ran/notes.md', line: 1, what: 'user folder' }]);
});

test('one git asks every remote branch for a marker', (t) => {
  const { dir, commit, base } = makeRepo(t);
  for (let at = 0; at < 20; at += 1) git(dir, 'update-ref', `refs/remotes/origin/b${at}`, git(dir, 'commit-tree', '-m', `b${at}`, `${base}^{tree}`));
  commit({ 'docs/design/none/notes.md': `${FOLDER}\n` }, 'notes');
  const trace = path.join(dir, '.git', 'trace');
  process.env.GIT_TRACE = trace;
  t.after(() => delete process.env.GIT_TRACE);
  assert.equal(scanRange(dir, base, 'HEAD').length, 1);
  const starts = fs.readFileSync(trace, 'utf8').split('\n').filter((line) => line.includes('trace: built-in'));
  assert.ok(starts.length < 10, `${starts.length} gits for 20 branches`);
});

test("a first commit's files are read whatever log.showRoot says", (t) => {
  const { dir, commit } = makeRepo(t);
  git(dir, 'config', 'log.showRoot', 'false');
  git(dir, 'checkout', '-q', '--orphan', 'fresh');
  commit({ 'a.md': `${FOLDER}\n` }, 'a start of its own');
  assert.deepEqual(scanRange(dir, 'main', 'HEAD'), [{ file: 'a.md', line: 1, what: 'user folder' }]);
});

test('a message the destination already holds passes, a file line it holds does not', (t) => {
  const { dir, commit, base } = makeRepo(t);
  const pushed = commit({ 'a.md': `${FOLDER}\n` }, `pushed from ${FOLDER}`);
  git(dir, 'update-ref', 'refs/remotes/origin/slice', 'HEAD');
  const sha = commit({}, `not pushed yet, from ${FOLDER}`);
  const [message, line] = [(id) => ({ commit: id, line: 1, what: 'user folder' }), { file: 'a.md', line: 1, what: 'user folder' }];
  assert.deepEqual(scanRange(dir, base, 'HEAD'), [message(sha), line]);
  // To anywhere else both messages are new: another remote, one never fetched, a URL.
  git(dir, 'update-ref', 'refs/remotes/fork/main', base);
  for (const from of ['fork/*', 'never-fetched/*', 'https://host.test/o/r.git/*']) assert.deepEqual(scanRange(dir, from, 'HEAD'), [message(sha), message(pushed), line], from);
});

test("a new file's name is read too, and a refusal never repeats it", (t) => {
  const { dir, commit, base } = makeRepo(t);
  const flat = ['C-', 'Users', NAME, 'notes'].join('-'); // as Claude Code names a project
  commit({ 'plain.md': 'x\n', 'icon@2x.png': 'x\n', 'react@18.md': 'x\n' }, 'three plain names');
  assert.deepEqual(scanRange(dir, base, 'HEAD'), []);
  commit({ [`${flat}.md`]: '', [`to ${ADDRESS}.md`]: `fine\n${FOLDER}\n` }, 'an empty file, and one with a line');
  git(dir, 'mv', 'plain.md', `${flat}-2.md`);
  commit({}, 'a rename');
  const hits = scanRange(dir, base, 'HEAD');
  assert.deepEqual(hits, [
    { file: '<user folder>-notes-2.md', line: 0, what: 'user folder' }, { file: '<user folder>-notes.md', line: 0, what: 'user folder' },
    { file: 'to <email address>', line: 0, what: 'email address' }, { file: 'to <email address>', line: 2, what: 'user folder' },
  ]);
  assert.ok(refusal(hits).startsWith('<user folder>-notes-2.md:its name user folder\n'), refusal(hits));
  assert.ok(!refusal(hits).includes(NAME), 'the text itself is not repeated');
  // An address whose own ending is also a document's.
  const named = git(dir, 'rev-parse', 'HEAD');
  commit({ [at('t.marwick', 'quillfen.org')]: 'x\n' }, 'an org address');
  assert.deepEqual(scanRange(dir, named, 'HEAD'), [{ file: '<email address>', line: 0, what: 'email address' }]);
  // An edit of a file that already has the name is old text.
  const before = git(dir, 'rev-parse', 'HEAD');
  commit({ [`${flat}.md`]: 'more\n' }, 'an edit');
  assert.deepEqual(scanRange(dir, before, 'HEAD'), []);
});

test('text git calls binary is read, a real binary is not', (t) => {
  const { dir, commit, base } = makeRepo(t);
  const mark = '\uFEFF';
  const bigEndian = (text) => Buffer.from(text, 'utf16le').swap16();
  commit({
    '.gitattributes': '*.lock.md -diff\n',
    'a.lock.md': `fine\n${FOLDER}\n`,
    'big.txt': bigEndian(`${mark}fine\r\n${TEMP}\r\n`),
    'bare.txt': Buffer.from(`fine\r\n${ADDRESS}\r\n`, 'utf16le'),
    'little.txt': Buffer.from(`${mark}\u00c9cole\r\n${ADDRESS}\r\n`, 'utf16le'),
    'long.txt': Buffer.from(`${mark}# ${'\u6587'.repeat(5000)}\n${ADDRESS}\n`, 'utf16le'),
    'real.dat': Buffer.concat([Buffer.from([0x89, 0x50, 0x00, 0x01, 0xff]), Buffer.from(FOLDER)]),
  }, 'text of five kinds and a binary');
  const line = (file, what) => ({ file, line: 2, what });
  assert.deepEqual(scanRange(dir, base, 'HEAD'), [line('a.lock.md', 'user folder'), line('bare.txt', 'email address'), line('big.txt', 'temp folder'), line('little.txt', 'email address'), line('long.txt', 'email address')]);

  const before = git(dir, 'rev-parse', 'HEAD');
  commit({ 'little.txt': Buffer.from(`${mark}new\r\n\u00c9cole\r\n${ADDRESS}\r\n${FOLDER}\r\n`, 'utf16le') }, 'an edit round an old line');
  assert.deepEqual(scanRange(dir, before, 'HEAD'), [{ file: 'little.txt', line: 4, what: 'user folder' }]);

  // Blank lines at the top count.
  const last = git(dir, 'rev-parse', 'HEAD');
  commit({ 'b.lock.md': `\n\n${FOLDER}\n`, 'blank.txt': Buffer.from(`\r\n\r\n${ADDRESS}\r\n`, 'utf16le') }, 'blank lines first');
  assert.deepEqual(scanRange(dir, last, 'HEAD'), [{ file: 'b.lock.md', line: 3, what: 'user folder' }, { file: 'blank.txt', line: 3, what: 'email address' }]);
});

test('every new commit is read, however the text is laid out', (t) => {
  const { dir, commit, base } = makeRepo(t);
  // A line undone by a later commit is pushed all the same; one that looks like a diff's own header hides nothing.
  commit({ 'a.md': `++ b/decoy.md\n@@ -1 +1 @@\n${FOLDER}\n` }, 'diff --git a/x b/x\n\n@@ -1 +1 @@');
  commit({ 'a.md': 'clean\n' }, 'undo');
  assert.deepEqual(scanRange(dir, base, 'HEAD'), [{ file: 'a.md', line: 3, what: 'user folder' }]);

  // A line only a merge's own resolution adds.
  const before = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'side');
  const side = commit({ 'a.md': 'side\n' }, 'side');
  git(dir, 'checkout', '-q', 'main');
  const main = commit({ 'a.md': 'main\n' }, 'main');
  assert.throws(() => git(dir, 'merge', '-q', 'side'));
  commit({ 'a.md': `both\n${FOLDER}\n` }, 'merge');
  assert.deepEqual(scanRange(dir, [before, side, main], 'HEAD'), [{ file: 'a.md', line: 2, what: 'user folder' }]);
});

test('a scan that cannot run throws', (t) => {
  const { dir, base } = makeRepo(t);
  assert.throws(() => scanRange(dir, 'no-such-commit', 'HEAD'));
  assert.throws(() => scanRange(dir, base, '--all'));
  assert.throws(() => scanRange(path.join(dir, 'gone'), base, 'HEAD'));
});

test('an allowed address passes, and a refusal prints the command that allows one', (t) => {
  assert.deepEqual(kinds(`mail ${ADDRESS}`, 'prose', [ADDRESS]), []);
  assert.deepEqual(kinds(`mail ${ADDRESS}`, 'code', [ADDRESS.toUpperCase()]), []);
  assert.deepEqual(kinds(`in ${FOLDER}\\x`, 'prose', [FOLDER]), []);
  // Only the whole text is allowed: not a longer address, not another one on the line, not by a fragment.
  assert.deepEqual(kinds(`mail x${ADDRESS}`, 'prose', [ADDRESS]), ['email address']);
  assert.deepEqual(kinds(`${ADDRESS} or ${at('oletta', 'quillfen-post.net')}`, 'prose', [ADDRESS]), ['email address']);
  assert.deepEqual(kinds(`mail ${ADDRESS}`, 'prose', ['', 'a', '@']), ['email address']);

  const { dir, commit, base } = makeRepo(t);
  commit({ 'a.md': `${ADDRESS}\n` }, 'a support address');
  const run = () => spawnSync(process.execPath, [SCRIPT, base], { cwd: dir, encoding: 'utf8' });
  const refused = run();
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout.split('\n')[0], 'a.md:1 email address');
  assert.ok(refused.stdout.includes('git config --local --add pilot.allow-text'), refused.stdout);
  assert.ok(!refused.stdout.includes(ADDRESS), 'the text itself is not repeated');
  git(dir, 'config', '--local', '--add', 'pilot.allow-text', ADDRESS);
  const allowed = run();
  assert.deepEqual([allowed.status, allowed.stdout], [0, '']);
});

test('a refused message is told to name the path relative to the repository', () => {
  const relative = /relative to the repository/;
  assert.match(refusal([{ commit: 'a'.repeat(40), line: 1, what: 'user folder' }]), relative);
  assert.match(refusal([{ file: 'a.md', line: 1, what: 'user folder' }]), /user folder\ntake it out\./, 'one sentence when a caller joins the lines');
  assert.doesNotMatch(refusal([{ file: 'a.md', line: 1, what: 'user folder' }]), relative);
});

test('the first 50 hits are listed, and how many more', (t) => {
  const { dir, commit, base } = makeRepo(t);
  commit({ 'a.md': `${FOLDER}\n`.repeat(53) }, 'many');
  const said = spawnSync(process.execPath, [SCRIPT, base, 'HEAD'], { cwd: dir, encoding: 'utf8' }).stdout.split('\n');
  assert.deepEqual([said[49], said[50]], ['a.md:50 user folder', 'and 3 more']);
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'no-such-commit'], { cwd: dir, encoding: 'utf8' }).status, 2);
});
