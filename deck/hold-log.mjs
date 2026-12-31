/**
 * The hold log (deck-never-blocks spec 3): work that keeps the main thread over 200 ms leaves one line in `deck.log`
 * through the daemon's stderr tee, `[deck] <ISO time> held <ms> ms by <name>, <route or nobody> waited`. Each dispatch
 * point marks main with its name; the loop sampler's tick (`slow-read.mjs`) ends the hold and says its longest segment,
 * whose own ms the line carries. Who waited is the first request served after that segment, up to the end of the loop
 * pass the tick ran in, since the loop may serve one the hold kept waiting before the tick or just after it. A name is
 * always this code's own word, never a request's text: a path or tool it does not know is `other`.
 */
const HOLD_MS = 200;
/** The sampler's interval: a tick that comes later than this waited on a hold. */
export const TICK_MS = 20;

const UNNAMED = 'unnamed';
const OTHER = 'other';

let sampling = false;
let name = UNNAMED;
/** When the segment `name` is charged for began. */
let since = Infinity;
/** When the hold began: at its first mark, or when the tick it delayed was due. The idle wait before either is no hold. */
let began = Infinity;
/** The longest segment so far, and in `waited` the route of the first request that came after it. */
const noSegment = () => ({ name: UNNAMED, ms: 0, waited: undefined });
let longest = noSegment();
/** The segment of a hold that ended and is not said yet, while a request it kept waiting may still be served. */
let unsaid;

function closeSegment(now) {
  const ms = now - since;
  if (ms > longest.ms) longest = { name, ms, waited: undefined };
}

/** From here main is charged to `next`, until the next mark or tick. */
export function mark(next) {
  const now = performance.now();
  closeSegment(now);
  name = next;
  since = now;
  began = Math.min(began, now);
}

/** The name main is charged to now, for work that goes on in a later turn to `mark` again. */
export const charged = () => name;

/** Runs `fn` under `next`, then gives the charge back; answers `fn`'s value. An async `fn` is charged to its first await. */
export function held(next, fn) {
  const back = name;
  mark(next);
  try {
    return fn();
  } finally {
    mark(back);
  }
}

/**
 * The sampler's: says the hold since the last tick when it was over `HOLD_MS`, and starts the next. The first only starts.
 * `later` runs the saying once the requests that waited are served; without one it is said in place.
 */
export function tick(now, later = (say) => say()) {
  closeSegment(now);
  if (sampling && now - began > HOLD_MS) {
    const hold = longest;
    const at = new Date().toISOString();
    unsaid = hold;
    later(() => {
      if (unsaid === hold) unsaid = undefined;
      console.error(`[deck] ${at} held ${Math.round(hold.ms)} ms by ${hold.name}, ${hold.waited ?? 'nobody'} waited`);
    });
  }
  sampling = true;
  name = UNNAMED;
  since = now + TICK_MS;
  began = since;
  longest = noSegment();
}

/** The deck's routes by whole path, and those that carry an id by their prefix, which is all a line shows of them. */
const PATHS = new Set([
  '/', '/add-deck', '/alerts', '/clear-notice', '/clear-notices', '/close', '/create', '/dismiss', '/dismiss-item', '/events',
  '/items', '/move', '/open', '/pause', '/pictures', '/remove-deck', '/reopen', '/reply', '/start-session', '/step', '/switch', '/switch-cancel',
  '/api/agents', '/api/budget', '/api/crew-hold', '/api/exit', '/api/fact', '/api/health', '/api/items', '/api/landing', '/api/media',
  '/api/pause', '/api/record', '/api/release-wait', '/api/runs', '/api/started', '/api/steps', '/api/tickets', '/api/tool', '/api/usage', '/api/view',
]);
const PREFIXES = ['/thread/', '/media/', '/ui/'];
const METHODS = new Set(['GET', 'HEAD', 'POST']);

function routeName({ method, url }) {
  const [pathname] = url.split('?', 1);
  const known = PATHS.has(pathname) ? pathname : PREFIXES.find((prefix) => pathname.startsWith(prefix));
  return known !== undefined && METHODS.has(method) ? `${method} ${known}` : OTHER;
}

/**
 * Marks a request as it arrives and again once its body is read, since most of a write's work runs after that. Called
 * before a body reader listens, so it hears `end` first; Node drains an unread body after the answer, which is no work.
 */
export function markRequest(request, response) {
  const route = routeName(request);
  mark(route);
  (unsaid ?? longest).waited ??= route;
  request.once('end', () => {
    if (!response.writableEnded) mark(route);
  });
}

/** Marks a tool call; `tools` is the deck's own list. */
export const markTool = (tool, tools) => mark(tools.some((known) => known.name === tool) ? `tool:${tool}` : OTHER);
