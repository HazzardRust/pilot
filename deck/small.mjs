/**
 * What a small job is (docs/design/run-facts/small-jobs.md; ADR small-jobs): one that starts at once, holds no lane and
 * lands on the user's Sign off with a builder and one separate reviewer. The rules here are pure; `store-small.mjs`
 * writes, and `scripts/small-size.mjs` measures.
 */
import { featureChangedNames, gate2EvidenceGaps, namesOf, recordNaming } from './gate2-evidence.mjs';
import { KIND_GATE1, KIND_GATE2, KIND_QUESTION, chosenOf, isLanding, isOpen, messagesOf, sameRepo, stateOf, ticketQueueOf } from './items.mjs';

/** The one place the numbers live, both the user's (26 December 2026): changed lines outside tests, and jobs at once in a repository. */
export const SMALL = Object.freeze({ lines: 300, jobs: 2 });

/** What the user presses to let a job stay small past the bar, on a question whose body says `Size: <n> lines`. */
export const KEEP_SMALL = 'Keep it small';

export const NEVER = 'sign-in, permissions, secrets or data that cannot be recovered';

/** Words of a path that say it is sign-in, permission, secret or stored-data work; a pair is two words in a row. */
const WORDS = new Set(['auth', 'authn', 'authz', 'authentication', 'authenticate', 'authorization', 'authorisation', 'authorize', 'authorise', 'login', 'logon', 'signin', 'signup', 'oauth', 'oauth2', 'oidc', 'saml',
  'sso', 'jwt', 'session', 'sessions', 'cookie', 'cookies', 'crypto', 'encrypt', 'decrypt', 'encryption', 'apikey', 'apikeys', 'password', 'passwords', 'passwd', 'permission', 'permissions', 'acl', 'rbac', 'allowlist', 'consent', 'secret', 'secrets', 'credential', 'credentials',
  'token', 'tokens', 'migration', 'migrations', 'backup', 'backups', 'restore', 'sql', 'prisma']);
const PAIRS = /\b(?:(?:sign|log) (?:in|on|up)|api keys?)\b/;
/** Files that hold secrets, or that say what an agent or a build may do; `hooks/` is the root's, since an app's `src/hooks/` is its own code. */
const FILES = [/(^|\/)\.env[^/]*$/, /\.(pem|key|p12|pfx)$/, /^hooks\//, /(^|\/)\.claude(-plugin)?\//, /(^|\/)settings[^/]*\.json$/, /(^|\/)\.mcp\.json$/, /^\.github\//, /^\.gitlab-ci\.yml$/, /(^|\/)codeowners$/];
/** A design token is a colour or a size, not a secret. */
const STYLE = /\.(css|scss|less)$/;

/**
 * Whether work on `path` is never small (spec 6). A floor under the pilot's own answer, not a proof: it reads names, so
 * sign-in code in a file called `util.js` is the pilot's and the reviewer's to say.
 */
export function isNeverSmall(path) {
  const name = path.toLowerCase();
  if (FILES.some((shape) => shape.test(name))) return true;
  const words = path.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((word) => WORDS.has(word) && !(STYLE.test(name) && word.startsWith('token'))) || PAIRS.test(words.join(' '));
}

/** `repo`'s open small jobs. */
export const smallJobsOf = (items, repo) => ticketQueueOf(items, repo, 'small');

/** Those not signed yet: a signed one is the lander's, and a landed one waits only for the user's own steps. */
export const activeSmallOf = (items, repo) => smallJobsOf(items, repo).filter((job) => !isLanding(job, items));

/** Those an agent is at: one whose gate2 is up waits for the user and holds no agent, until a `Not yet` sends it back. */
export const busySmallOf = (items, repo) =>
  activeSmallOf(items, repo).filter((job) => !items.some((item) => item.kind === KIND_GATE2 && item.ticket === job.id && isOpen(item) && chosenOf(item) === null));

/** Whether a new gate of `kind` on `ticket` replaces its open unsigned one: a gate1 always, a gate2 on a small job, which nothing pivots. */
export const replacesGate = (kind, ticket) => kind === KIND_GATE1 || (kind === KIND_GATE2 && ticket !== undefined && stateOf(ticket) === 'small');

/** The lines `ticket` may change: the bar, or the size the user pressed `KEEP_SMALL` on; never an agent's or the deck's answer. */
export function linesAllowed(items, ticket) {
  const kept = items.filter((item) => item.kind === KIND_QUESTION && item.ticket === ticket.id && sameRepo(item.repo, ticket.repo)).flatMap((item) => {
    const said = messagesOf(item).filter((message) => message?.from === 'user').at(-1)?.text;
    const size = /^Size: (\d{1,6}) lines\b/m.exec(String(item.body))?.[1];
    return size !== undefined && typeof said === 'string' && said.split('\n', 1)[0] === KEEP_SMALL ? [Number(size)] : [];
  });
  return Math.max(SMALL.lines, ...kept);
}

/** A measured change in words, `{ ok, line }`: `size` is `sizeOf`'s, `allowed` the lines it may change. */
export function judge({ lines, testLines, binaries, protectedPath, unread }, allowed) {
  if (protectedPath !== undefined) return { ok: false, line: `${protectedPath} is never small: it may touch ${NEVER}; deck_ticket full plans the job in full` };
  if (unread !== undefined) return { ok: false, line: `${unread} changes lines nobody can count, in a file git reads as binary; deck_ticket full plans the job in full` };
  const uncounted = binaries > 0 ? `, ${binaries} binary file${binaries === 1 ? '' : 's'} not counted` : '';
  return { ok: lines <= allowed, line: `${lines} of ${allowed} changed lines outside tests, ${testLines} in tests${uncounted}` };
}

const REVIEWER = /(?:-reviewer|^silent-failure-hunter)$/;

/**
 * What a small job's gate2 still owes, every gap at once: the plain answer, its proof and its security line as any
 * gate2's, a `Review:` line, a reviewer the record saw finish, and a size inside what is allowed. `size` is `sizeOf`'s
 * answer, or `{ error }`: a change nobody could measure is not small.
 */
function smallGate2Gaps(items, ticket, item, record, size, changedNames) {
  const gaps = gate2EvidenceGaps({ ...ticket, plan: { surface: false } }, item, changedNames);
  // Seen by the tools, never typed, and after the commit the user last sent back.
  const last = items.findLast((each) => each.kind === KIND_GATE2 && each.ticket === ticket.id && each.sha !== item.sha);
  const since = [ticket.smallAt, last?.postedAt].filter(Boolean).sort().at(-1) ?? '';
  if (!/^Review: \S/m.test(item.body)) gaps.push("a small job's gate2 carries a Review: line, its reviewer's verdict and name");
  const reviewed = (Array.isArray(record?.agents) ? record.agents : []).some((row) => row.id !== undefined && REVIEWER.test(row.agent) && row.end !== undefined && row.end >= since);
  if (!reviewed) gaps.push(`no separate reviewer has finished on ${ticket.id}: a small job has one builder and one reviewer`);
  if (!size || size.error !== undefined) return [...gaps, `the size of ${ticket.id} could not be measured (${size?.error ?? 'its branch was not read'})`];
  const { ok, line } = judge(size, linesAllowed(items, ticket));
  if (ok) return gaps;
  return [...gaps, (size.protectedPath ?? size.unread) !== undefined ? line : `${line}: it outgrew small, so ask the user, a question on ${ticket.id} with \`Size: ${size.lines} lines\` and the options ${KEEP_SMALL} or Make it a full job`];
}

/** A gate2's evidence gaps: a small job's own, else a planned ticket's. `reads` is what git answered for this post. */
export function gate2Gaps(deck, ticket, item, reads) {
  const record = recordNaming(deck.records, item.repo, ticket?.id);
  const names = () => namesOf(reads, () => featureChangedNames(item.repo, record?.base, item.sha));
  return ticket && stateOf(ticket) === 'small' ? smallGate2Gaps(deck.items, ticket, item, record, reads?.size, names) : gate2EvidenceGaps(ticket, item, names);
}
