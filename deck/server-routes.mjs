/**
 * The deck's surface: the page a human reads, and the JSON API a Claude session's
 * stdio client calls. Both run inside the daemon (`deck/daemon.mjs`), over the one
 * store in `deck/store.mjs`, which is what makes the daemon the only writer (L3).
 *
 * Slice 1 had one process per session, each trying to bind the port and each writing
 * the store directly. Slice 2 split that in two: this file is the long-lived half, and
 * `deck/client.mjs` is the per-session half that has no way to touch the store at all.
 * The guards did not change with the move and must not: `isOwnHost` on every route,
 * the Origin check on every write, and one size limit shared by the form and the API.
 * The API is held to two more, because it is the newer door — a JSON content type,
 * which a cross-site form cannot send, and a transport bound on the request body.
 *
 * `deck_wait` is the first layer of A1. It is a long poll: the request is parked on an event and
 * answered the moment a reply is written, or when its timeout elapses. There is deliberately no loop
 * and no interval — a poll that woke every second to look at the store would cost a file read a
 * second per waiting session, for a latency nobody would notice the difference in.
 *
 * Slice 3 took the HTML out: `deck/ui/render.mjs` decides what a page looks like and
 * this file decides which page answers a request. The same event the long poll is
 * parked on now also drives `/events`, so the browser learns about a change the moment
 * a waiting session does, and neither of them polls for it.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { setAlertSwitch } from './alert-switch.mjs';
import { AgentRefusal, holdCrewSeen, isAgentType, listAgents, noteAgent } from './agents.mjs';
import { fillLanes } from './chain.mjs';
import { HANDOFF_FAILED, KIND_CREW_HANDOFF, KIND_GATE2, KIND_HANDOFF, KIND_STEPS, SIGN_OFF, chosenOf, isGate, ownerOf, pageOnly } from './items.mjs';
import { summonExplorer } from './explorer-summons.mjs';
import { ensureLander, ensureLanderSoon } from './lander.mjs';
import { startLanding } from './landing.mjs';
import { markRequest } from './hold-log.mjs';
import { recordAnswer, withPlanDir } from './record-answer.mjs';
import { answerOpen } from './launch.mjs';
import { openDeck } from './open.mjs';
import { selectItems } from './read.mjs';
import { sameRepo } from './runs.mjs';
import { WRITING_TOOLS, readLimit, releaseWaits, runTool } from './server-tools.mjs';
import {
  THREAD_PATH, UI_ASSETS, UnsupportedMediaType, announceChange, armHandoffs, backPath, browserCount,
  deckGuard, isAuthorized, isOwnHost, isTrustedOrigin, landRefusal, landRefusedPress, readFormBody, readJsonBody,
  refuseWithoutSecret, replyFrom, send, sendJson, threadIdIn, watchForChanges,
} from './server-wait.mjs';
import { clearStarting, startSession } from './session.mjs';
import {
  DeckRefusal, addDeck, addReply, archivedItem, coPilotFor, clearAllNotices, clearNotice, closeItem, createThread, currentSeq,
  dismissItem, dismissRun, listItems, listLiveRuns, listRuns, deckSnapshot, moveTicket, cancelSwitch, refuseLaneSwitch, requestSwitch,
  recordsFor, registerRun, releaseCoPilot, removeDeck, reopenItem, setBudget, storedTabFor,
} from './store.mjs';
import { addedOf } from './store-core.mjs';
import { noteCoPilotAgent } from './store-tickets.mjs';
import { queueView } from './tickets.mjs';
import { renderDeckPage, renderHomePage, renderThreadPage } from './ui/render.mjs';
import { readUsage } from './usage.mjs';
import { SCREENS } from './view/index.mjs';
import { viewReply } from './view-pool.mjs';
import { pageLanes, readDeck } from './view/reads.mjs';
import { seeThread } from './view/thread.mjs';
import { stepRoute } from './step-route.mjs';
import { deckUrl } from './tools.mjs';
import { healthOf } from './health.mjs';
import { logRefusal } from './refusal-log.mjs';
import { exitRoute } from './exit-route.mjs';
import { factRoute } from './facts.mjs';
import { filesOfForm, mediaRoute } from './media-route.mjs';
import { pauseRoute } from './pause-route.mjs';
import { RUN_ROUTES, noFraming, runRoute } from './run-route.mjs';
import { stepsRoute } from './steps-route.mjs';
import { writeTurn } from './write-line.mjs';
import { step } from '../hooks/lib/wrapper-log.js';
import { failedReason, traceRows } from './trace.mjs';

// --- routes ----------------------------------------------------------------

/**
 * Whether a write came from the deck's own page: an Origin present and matching the
 * Host. Stricter than `isTrustedOrigin`, which lets an absent Origin through for curl
 * and the stdio client; the writes that change a whole deck take neither.
 */
const fromOwnPage = (request) => request.headers.origin === `http://${request.headers.host}`;

/** The guard's exemptions, by name and never by prefix (deck-token L4): `/open` checks its own key, the UI's files and health hold no deck data. */
export const OPEN_ROUTES = (request, pathname) => request.method === 'GET' && (pathname === '/open' || pathname === '/api/health' || UI_ASSETS.has(pathname));

async function route(request, response, open, start, land, exit, guard, summon) {
  if (!isOwnHost(request)) {
    return send(response, 421, 'text/plain; charset=utf-8', 'the deck answers only to its own loopback address\n');
  }

  // A request target `URL` cannot parse is a 400, not a crash. Slice 1 could afford to
  // let this throw: one server per session meant it took down only its own. One daemon
  // per machine (L3) turns the same throw into any local process killing every session's
  // deck, and every parked `deck_wait` holding a connection open, with a single packet.
  let pathname;
  let query;
  try {
    ({ pathname, searchParams: query } = new URL(request.url, deckUrl()));
  } catch {
    return send(response, 400, 'text/plain; charset=utf-8', 'the deck could not read that request target\n');
  }
  const isWrite = request.method === 'POST';

  if (isWrite && !isTrustedOrigin(request)) {
    return send(response, 403, 'text/plain; charset=utf-8', 'the deck only accepts replies posted from its own page\n');
  }
  if (!OPEN_ROUTES(request, pathname) && !isAuthorized(request, guard.secret())) return refuseWithoutSecret(response, pathname, guard.file);
  if (request.method === 'GET' && pathname === '/open') return answerOpen(request, response, query.get('key'), guard);

  // The home screen is the status table and the queue in one view (L4). The list of
  // everything the deck has ever held is a page of its own behind it, because nothing
  // is ever discarded (L14) and a month of history is not what the user came to read.
  //
  // `?run=` is which run that view is of, and lives in the URL so that the
  // in-place swap has nothing to carry (D1): no script needs to remember it. The
  // router reads it and decides nothing about it: whether it names a run the deck
  // holds is the renderer's question, and a value that names none renders the overview
  // rather than a 404, because a run can vanish between two of those swaps (D2 of run-tabs).
  if (request.method === 'GET' && pathname === '/') {
    // Stored runs, not live ones: a run whose session has gone keeps its tab while it
    // has an open thread (spec 6), and `tabsOf` is what decides that it has ended.
    // `all=1` is the Everything toggle: the same scope, with what it has already
    // settled listed after what is waiting on it. It is read here and decided
    // nowhere else — a view that lives in the address is one the in-place swap
    // carries for free and one the browser's own Back goes back through, and
    // the user asked for it to be exactly that light: "reset each load".
    //
    // Every list from one read of the shared snapshot, as the Rune home reads it (press-read-once L2), since the
    // renderer opens no file of its own (spec 10); the roster and parked waits are the daemon's own memory (L7).
    const reads = readDeck();
    const page = renderHomePage(
      reads.items,
      reads.runs,
      query.get('run'),
      query.get('all') === '1',
      reads.numbers,
      reads.agents,
      undefined,
      reads.added,
      // An /add-deck refusal's reason, drawn beside the + box it came from.
      query.get('refused'),
      // A Start refusal's reason, drawn in that control on its tab.
      query.get('sessionRefused'),
      reads.alerts,
      // Both lanes per deck, its live co-pilot and its switch records (ticket-state-accents L3).
      reads.lanes,
      // The waits parked right now, by repository, which the tab's state line reads as `listening` (L5).
      reads.held,
      // Whose record the Status tab draws (three-lanes L8): view state only, and the renderer drops an id that is no
      // held lane's ticket rather than echo it. Then the user's pause.
      query.get('ticket'), reads.pause,
    );
    return send(response, 200, 'text/html; charset=utf-8', page);
  }

  if (request.method === 'GET' && pathname === '/items') {
    const deck = deckSnapshot(); // one read for the page (press-read-once L2)
    return send(response, 200, 'text/html; charset=utf-8', renderDeckPage(deck.items, listRuns(deck), listAgents(), pageLanes()));
  }

  /**
   * deck_read's selection over HTTP (audit-f1-f7 spec 4, L1), for a curl that wanted
   * the items and not `/items`' page. A read, like `/api/record`: it marks no reply
   * delivered (L3), because hand-off belongs to a session's tool call (ADR 0041).
   */
  if (request.method === 'GET' && pathname === '/api/items') {
    const asked = query.get('limit');
    const { limit } = readLimit({ limit: asked === null ? undefined : Number(asked) });
    const id = query.get('id') ?? undefined;
    const items = listItems();
    const found = id && (items.find((item) => item.id === id) ?? archivedItem(id));
    if (id && !found) return sendJson(response, 404, { error: `no item ${id} to read` });
    const brief = query.get('brief') === '1';
    const chosen = selectItems(found ? [found] : items, { id, open: query.get('open') === '1', limit, brief });
    return sendJson(response, 200, {
      seq: currentSeq(),
      total: items.length,
      items: brief ? chosen : chosen.map((item) => ({ ...item, owner: ownerOf(item) })),
    });
  }

  /**
   * The Rune deck's one read (rune-deck-ui L2): every region of a screen from one store read, as JSON.
   * Behind the secret like every route but OPEN_ROUTES; it writes nothing.
   */
  if (request.method === 'GET' && pathname === '/api/view') {
    const screen = query.get('screen') ?? 'home';
    if (!SCREENS.has(screen)) return sendJson(response, 404, { error: `no screen ${screen}` });
    const asked = { screen, run: query.get('run'), all: query.get('all') === '1', ticket: query.get('ticket'), id: query.get('id'), archive: Object.fromEntries(query) };
    // Reading a thread is seeing it, as `GET /thread/<id>` below: its notice clears before the read (S8).
    if (screen === 'thread') {
      if (deckSnapshot().items.find((item) => item.id === asked.id)?.notice !== undefined) await writeTurn();
      seeThread(asked.id, announceChange);
    }
    return viewReply(response, asked);
  }

  if (request.method === 'GET' && pathname.startsWith(THREAD_PATH)) {
    const id = threadIdIn(pathname);
    const find = (deck) => (id === null ? undefined : deck.items.find((candidate) => candidate.id === id) ?? archivedItem(id)); // archived: read-only
    let deck = deckSnapshot(); // one read for the page (press-read-once L2)
    let item = find(deck);
    if (!item) return send(response, 404, 'text/plain; charset=utf-8', 'no such thread on the deck\n');
    // The user at the thread has seen its close (spec 8, L6), its own refresh included; an archived one writes nothing.
    // The clear is a write, then one fresh snapshot draws the page: the frozen snapshot is never changed (L3).
    if (item.notice !== undefined && deck.items.includes(item)) {
      await writeTurn();
      seeThread(item.id, announceChange);
      item = find((deck = deckSnapshot())) ?? item;
    }
    return send(
      response,
      200,
      'text/html; charset=utf-8',
      // `all=1` is the toggle here too: which list the arrows and X/N walk.
      // A refused press's reason (L3): drawn only for a same-origin navigation, the 303 from our
      // own POST, never for a link from elsewhere or a typed URL. Not for the page's own refresh
      // either: it fetches `location.href`, so a crafted link's query would come back same-origin.
      renderThreadPage(item, deck.items, listRuns(deck), listAgents(), query.get('all') === '1', addedOf(deck),
        request.headers['sec-fetch-site'] === 'same-origin' && request.headers['sec-fetch-mode'] === 'navigate'
          ? query.get('refused')
          : null,
        pageLanes(), !deck.items.includes(item)),
    );
  }

  // `no-cache` rather than the pages' `no-store`: the browser may keep an
  // asset, but asks again on every load, so a deck upgraded under an open tab
  // is running the new code (or icon) the next time the page loads.
  if (request.method === 'GET' && UI_ASSETS.has(pathname)) {
    const asset = UI_ASSETS.get(pathname);
    response.writeHead(200, {
      'content-type': asset.contentType,
      'cache-control': 'no-cache',
    });
    return response.end(fs.readFileSync(asset.file));
  }

  if (request.method === 'GET' && pathname === '/events') {
    return watchForChanges(response);
  }

  if (isWrite && pathname === '/reply') {
    const form = await readFormBody(request, 'that reply');
    const id = form.get('id');
    // The item, for its kind alone: what `Sign off` means is the walkthrough's,
    // and a question may carry an option spelled the same way (`replyFrom`). An archived one's refusal lands on its page.
    const answered = deckSnapshot().items.find((candidate) => candidate.id === id) ?? archivedItem(id);
    const text = replyFrom(form, answered?.kind);
    // A gate's Sign off and a question's `Drop it` are the page's alone (`pageOnly`),
    // as the gate's Dismiss is: an absent Origin, which `isTrustedOrigin` lets through for curl, is refused.
    const chosen = chosenOf({ options: answered?.options, replies: [{ from: 'user', text }] });
    const pressed = chosen === SIGN_OFF;
    const guarded = pageOnly(answered?.kind, chosen);
    if (guarded && !fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', `${guarded} is only taken from the deck's own page\n`);
    }
    try {
      addReply(id, text, filesOfForm(form, answered));
    } catch (err) {
      return landRefusedPress(request, response, answered, err);
    }
    // A page reply on a steps thread summons its explorer (steps-thread-explorer L4); any other reply stays unhanded, for the fallback.
    if (answered?.kind === KIND_STEPS && fromOwnPage(request)) try { summon(id, { announce: announceChange }); } catch (err) { console.error(`[deck] the reply on ${id} summoned nothing:`, err); }
    // The user's Handoff failed, stored, is the hand-off's last step (crew-handoff-trace spec 1): ids only, never the text,
    // and a reason derived from the trace itself, where it stalled (handoff-trace spec 1, A3).
    const handoff = answered?.kind === KIND_HANDOFF || answered?.kind === KIND_CREW_HANDOFF;
    if (handoff && chosen === HANDOFF_FAILED) {
      let reason = 'no trace';
      try {
        reason = failedReason(traceRows(), answered.id);
      } catch (err) {
        console.error(`[deck] the press on ${answered.id} read no trace:`, err);
      }
      step({ step: 'failed', kind: answered.kind, item: answered.id, ticket: answered.ticket, reason });
    }
    // The page's stored Sign off on a gate2 fills each queued lane in place, never by chainNext (gate2-frees-lane L2), then lands (gate2-lands L1).
    if (answered?.kind === KIND_GATE2 && pressed) {
      try { fillLanes(answered.repo, id); } catch (err) { console.error(`[deck] the press on ${id} filled no lane:`, err); }
      land(id, { announce: announceChange });
      // The deck starts the lander, never the pilot (standing-lander L1): one per repository, while a signed gate2 is due, after this answer.
      ensureLanderSoon(answered.repo, announceChange);
    } else if (answered?.kind === KIND_GATE2) {
      // The user's answer on a gate2 wakes a lander that ended idle under its `Needs attention:` (QA-F2).
      ensureLander(answered.repo);
    }
    announceChange('reply');
    // Back where the reply came from. A card's quick answer names its own page,
    // because answering a question from the home screen and being thrown into
    // the thread for it is the navigation the card exists to save (D7).
    //
    // Everything else goes back to the thread it was typed in, not to the list:
    // the user is in the middle of an argument and the next thing they read is
    // the rest of it. The fragment names the reply box, which sits directly
    // under the newest message. Without it the browser lands at the top of the
    // page, so saying anything threw the user back to the header and made them
    // scroll down to read the answer — "it instantly jumps me to the top of the
    // page and i dont like it". On a resolved thread there is no reply box and
    // no anchor, and the browser simply stays where it always did.
    response.writeHead(303, {
      location:
        backPath(form.get('back')) ??
        `${THREAD_PATH}${encodeURIComponent(String(id ?? ''))}#reply`,
      'cache-control': 'no-store',
    });
    return response.end();
  }

  // The user disagreeing with how a thread was closed (spec 21). The one write
  // the deck takes on a thread that is shut, and the user's alone: there is no
  // tool beside it, because the pilot closes a thread and never reopens one.
  //
  // The 303 goes back to the thread the button was pressed on, at the reply
  // box, for the same reason a typed reply does: a reopened thread has a reply
  // box again and reaching it is what the user reopened the thread for. No
  // `back` field is read — the button exists on one page, and it is this one.
  // Create (independence spec 3, 3b; run-chaining spec 11, ADR 0039): it only opens
  // a thread, which the pilot live on the repository answers and which waits when
  // none is. The Origin must still be present and match the Host, so curl and a
  // drive-by page are both refused; the page always sends one.
  if (isWrite && pathname === '/create') {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "Create is only taken from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that thread');
    const repo = form.get('repo');
    const thread = createThread({ name: form.get('name'), repo });
    announceChange('create');
    response.writeHead(303, { location: `${THREAD_PATH}${encodeURIComponent(thread.id)}`, 'cache-control': 'no-store' });
    return response.end();
  }

  // Remove (independence spec 18, A7): behind the same stricter Origin check
  // as Create, because it takes a tab off the strip. `removeDeck`
  // is the one place that refuses it while a live session is registered, and a
  // `DeckRefusal` there becomes the 400 below (`createDeckHttpServer`'s own
  // catch) — the confirm on the page is never the only gate. Always lands back
  // on the overview: the tab the user was just standing on is what removal
  // just took away.
  if (isWrite && pathname === '/remove-deck') {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "Close is only taken from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that removal');
    removeDeck(form.get('repo'));
    announceChange('remove-deck');
    response.writeHead(303, { location: '/', 'cache-control': 'no-store' });
    return response.end();
  }

  // Add a deck by path (deck-polish spec 5, L4, ADR 0048): behind Create's stricter
  // Origin check, because it puts a tab on the strip. `addDeck` is the one place the
  // path is checked; its `DeckRefusal` lands back on the form's `back` page with the
  // reason as `refused`, drawn beside the + box. Lands on the new tab, or on the tab
  // that directory already was.
  if (isWrite && pathname === '/add-deck') {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "Add is only taken from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that path');
    let added;
    try {
      added = addDeck(form.get('path'));
    } catch (err) {
      if (!(err instanceof DeckRefusal)) throw err;
      // Appended to `backPath`'s own answer rather than rebuilt through a URL, whose
      // dot-segment normalising could turn `/.//x` into a protocol-relative `//x`.
      const back = backPath(form.get('back')) ?? '/';
      const location = `${back}${back.includes('?') ? '&' : '?'}refused=${encodeURIComponent(err.message)}`;
      response.writeHead(303, { location, 'cache-control': 'no-store' });
      return response.end();
    }
    const { repo, created } = added;
    if (created) announceChange('add-deck');
    response.writeHead(303, { location: `/?run=${encodeURIComponent(repo)}`, 'cache-control': 'no-store' });
    return response.end();
  }

  // Start (start-end-session spec 1, 2, 6; L3, L6): behind Create's stricter Origin
  // check, because it opens a window running a session. The posted repo is only ever a
  // key: the tab it names is looked up among the stored ones, and that tab's own
  // spelling is what reaches `startSession`. A live tab is refused, so a second window
  // never opens beside a running session. Lands on the tab, where the session appears.
  if (isWrite && pathname === '/start-session') {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "Start is only taken from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that start');
    const tab = storedTabFor(form.get('repo'));
    try {
      if (!tab) throw new DeckRefusal('that directory is not a deck tab', 404);
      if (!tab.ended) throw new DeckRefusal('a session is already live in this deck', 409);
      // Start does not run mid-switch (ticket-state-accents spec 14, L12): Cancel or the take ends it first.
      refuseLaneSwitch(null, tab.repo, 'main');
      start(tab.repo);
    } catch (err) {
      return landRefusal(request, response, tab, err);
    }
    announceChange('start-session');
    response.writeHead(303, {
      location: backPath(form.get('back')) ?? `/?run=${encodeURIComponent(tab.repo)}`,
      'cache-control': 'no-store',
    });
    return response.end();
  }

  // A ticket's arrows (ticket-making spec 7, L3): behind Create's stricter Origin
  // check, because it rewrites a queue the chain reads. `moveTicket` refuses a head
  // going up, a tail going down, and anything not an open ticket; that refusal is
  // the 400 below. Back to the tab the arrow was on, by the form's own hidden
  // `back` field (N4) — the same field and the same `backPath` check every other
  // form on the deck already uses, rather than trusting the Referer header.
  if (isWrite && pathname === '/move') {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "A move is only taken from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that move');
    moveTicket(form.get('id'), form.get('direction'));
    announceChange('move');
    response.writeHead(303, { location: backPath(form.get('back')) ?? '/', 'cache-control': 'no-store' });
    return response.end();
  }

  // Continue's Confirm (ticket-state-accents spec 12, L9): behind `fromOwnPage` as `/move` is, because it
  // asks the pilot to put its ticket down. `requestSwitch`'s refusal is the usual 400.
  if (isWrite && pathname === '/switch') {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "A switch is only asked from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that switch');
    // The lane is `to`'s stage (three-lanes L4), so the form carries no lane. With no live run in the repository
    // nobody is there to stash, so a planning or concluding request completes at once (L15); a co-pilot request
    // (spec 17, a yellow `to`) is completed by `deck_ticket co-pilot <to>` only.
    const repo = form.get('repo');
    requestSwitch(repo, form.get('to'), { complete: !listLiveRuns().some((run) => typeof repo === 'string' && sameRepo(run.repo, repo)) });
    announceChange('switch');
    response.writeHead(303, { location: backPath(form.get('back')) ?? '/', 'cache-control': 'no-store' });
    return response.end();
  }

  // Cancel on the lit button (ticket-state-accents spec 13): the page's press only, as `/switch`.
  if (isWrite && pathname === '/switch-cancel') {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "A switch is only cancelled from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that cancel');
    cancelSwitch(form.get('repo'), form.get('to'));
    announceChange('switch-cancel');
    response.writeHead(303, { location: backPath(form.get('back')) ?? '/', 'cache-control': 'no-store' });
    return response.end();
  }

  // Weekly alerts (spec 15, L9): the right strip's toggle, the page's press only, as at
  // Create, then back where it was pressed. `on` or `off` and nothing else is written.
  if (isWrite && pathname === '/alerts') {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "weekly alerts are only switched from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that switch');
    const weekly = form.get('weekly');
    if (weekly !== 'on' && weekly !== 'off') {
      return send(response, 400, 'text/plain; charset=utf-8', 'weekly alerts are on or off\n');
    }
    setAlertSwitch({ weekly: weekly === 'on' });
    announceChange('alerts');
    response.writeHead(303, { location: backPath(form.get('back')) ?? '/', 'cache-control': 'no-store' });
    return response.end();
  }

  // A notice's × (spec 8, L6), and Mark all seen's listed ones in one write (notifications-seen A2, L3): the page's press only, then back.
  if (isWrite && (pathname === '/clear-notice' || pathname === '/clear-notices')) {
    if (!fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "a notice is only cleared from the deck's own page\n");
    }
    const form = await readFormBody(request, 'that clearing');
    if (pathname === '/clear-notices') clearAllNotices(form.get('ids')?.split(',')); else clearNotice(form.get('id'));
    announceChange('notice-clear');
    response.writeHead(303, { location: backPath(form.get('back')) ?? '/', 'cache-control': 'no-store' });
    return response.end();
  }

  if (isWrite && pathname === '/reopen') {
    const form = await readFormBody(request, 'that reopening');
    const id = form.get('id');
    // Reopening a dismissed gate makes an earlier Sign off reply count again, so on a gate it is
    // the page's press only, as at Dismiss.
    const shut = listItems().find((item) => item.id === id) ?? archivedItem(id);
    if (isGate(shut?.kind) && !fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "a gate's Reopen is only taken from the deck's own page\n");
    }
    try {
      reopenItem(id);
    } catch (err) {
      return landRefusedPress(request, response, shut, err);
    }
    announceChange('reopen');
    response.writeHead(303, {
      location: `${THREAD_PATH}${encodeURIComponent(id)}#reply`,
      'cache-control': 'no-store',
    });
    return response.end();
  }

  // The user closing an open question from its page (spec 7, L11, L12). Behind
  // the same trusted-origin check as every write here; `closeItem` refuses any
  // kind but a question itself. No `#reply` on the 303 for `/dismiss-item`'s
  // reason: a closed thread has no reply box to land on. A user thread's card
  // sends `back`, the page it was pressed on (deck-polish L9), and lands there.
  if (isWrite && pathname === '/close') {
    const form = await readFormBody(request, 'that closing');
    const id = form.get('id');
    try {
      closeItem(id);
    } catch (err) {
      return landRefusedPress(request, response, listItems().find((item) => item.id === id), err);
    }
    announceChange('close');
    response.writeHead(303, {
      location: backPath(form.get('back')) ?? `${THREAD_PATH}${encodeURIComponent(id)}`,
      'cache-control': 'no-store',
    });
    return response.end();
  }

  // The human at a hand-off item's own page saying "seen, done" (S17, spec 27).
  // A kind the deck does not know (A11) gets no reply from the pilot, so
  // without this the item sat on the home queue and in the status line's count
  // until the pilot happened to read it — for a kind it never replies to, that
  // could be never. One button, no confirm, because the way back is the same
  // Reopen button spec 21 already gives every closed thread.
  //
  // The 303 goes back to the thread, with no `#reply` fragment: dismissing
  // closes it, so there is no reply box left to land the reader on, and an
  // anchor naming an element the page no longer has is what used to throw the
  // reader to the top instead (the same bug `/reply`'s own comment records).
  if (isWrite && pathname === '/dismiss-item') {
    const form = await readFormBody(request, 'that dismissal');
    const id = form.get('id');
    // Dismiss closes a gate unsigned (merge-first L8), so on a gate it is the page's press only:
    // an absent Origin, which `isTrustedOrigin` lets through for curl, is refused as at Create.
    const dismissed = listItems().find((item) => item.id === id);
    if (isGate(dismissed?.kind) && !fromOwnPage(request)) {
      return send(response, 403, 'text/plain; charset=utf-8', "a gate's Dismiss is only taken from the deck's own page\n");
    }
    try {
      dismissItem(id);
    } catch (err) {
      return landRefusedPress(request, response, dismissed, err);
    }
    announceChange('dismiss-item');
    response.writeHead(303, {
      location: `${THREAD_PATH}${encodeURIComponent(id)}`,
      'cache-control': 'no-store',
    });
    return response.end();
  }

  // Taking a run off the deck by hand (spec 7, D13). A form post like every other
  // write the page makes, behind the same trusted-origin check above, answering a
  // 303 so the browser reloads rather than sitting on a page that no longer has
  // the run on it.
  //
  // It lands on the deck's front door and reads no `back` field. The run the
  // button names does not exist on the page any more, and `/` is the one address
  // that is always somewhere: the sole remaining live run's tab, or the overview
  // (`landingFor`). Nothing the browser sent reaches the `Location` header at
  // all, which is one less thing for the guard in `backPath` to have to be right
  // about. The control is on `/items` since L10, so this is now a step off that
  // page rather than off the dismissed run's own tab.
  if (isWrite && pathname === '/dismiss') {
    const form = await readFormBody(request, 'that dismissal');
    dismissRun(form.get('id'));
    announceChange('dismiss-run');
    response.writeHead(303, { location: '/', 'cache-control': 'no-store' });
    return response.end();
  }

  if (request.method === 'GET' && pathname === '/api/health') return sendJson(response, 200, healthOf());
  if (isWrite && pathname === '/api/fact') return factRoute(request, response); // what a hook or command saw (run-facts S1)
  if (isWrite && pathname === '/api/exit') return exitRoute(request, response, { exit });
  if (isWrite && pathname === '/step') return stepRoute(request, response); // a human step's tick, behind isTrustedOrigin above
  if (isWrite && RUN_ROUTES.includes(pathname)) return runRoute(request, response, { pathname, ownPage: fromOwnPage(request) }); // Run and Stop on a card
  if (isWrite && (pathname === '/pause' || pathname === '/api/pause')) return pauseRoute(request, response, { api: pathname === '/api/pause', ownPage: fromOwnPage(request) });
  if ((isWrite || request.method === 'GET') && pathname === '/api/steps') return stepsRoute(request, response, query);

  // Who is live, read-only, for `pilot status` (L6): not on health, which a starting client polls every 100 ms.
  if (request.method === 'GET' && pathname === '/api/agents') return sendJson(response, 200, { agents: listAgents() });

  if (request.method === 'GET' && pathname === '/api/runs') {
    // Two views of the same question, for two different askers. `?live=1` is
    // for a hook deciding whether a session is a pilot session at all
    // (`hooks/lib/deck.js`'s `isOnDeck`): identity, so it ignores staleness and
    // dismissal — a dismissed-but-live run must still gate its own session's
    // Stop and still receive its replies. The plain route is for the page,
    // which is right to stop showing a run once it is stale or dismissed.
    const runs = query.get('live') === '1' ? listLiveRuns() : listRuns();
    return sendJson(response, 200, { runs });
  }

  // The newest run record written in this directory and what its clients read beside it: `deck/record-answer.mjs`.
  if (request.method === 'GET' && pathname === '/api/record') return sendJson(response, 200, await withPlanDir(recordAnswer(query), query.get('repo')));

  /**
   * `pilot budget` setting the agent split (pilot-branch L27, A12). A local CLI's only: it sends no Origin,
   * and any page, the deck's own included, does; so no tab can raise how many agents a session spawns.
   */
  if (isWrite && pathname === '/api/budget') {
    if (request.headers.origin !== undefined) return sendJson(response, 403, { error: 'the agent split is set from the terminal, with pilot budget' });
    const { repo, main, yellow } = (await readJsonBody(request)) ?? {};
    return sendJson(response, 200, setBudget(repo, { main, yellow }));
  }

  /**
   * A repository's red queue for `pilot tickets` (merge-first spec 10, L11): the live ticket, the
   * other open red tickets in deck order and its merge decision; with `open=1`, every open ticket in any
   * state too (runs-build-on-each-other spec 10). A read, beside `/api/record` for the same reason: it
   * marks no reply delivered, so the architect never holds `deck_read`.
   */
  if (request.method === 'GET' && pathname === '/api/tickets') {
    const repo = query.get('repo');
    if (!repo) return sendJson(response, 400, { error: 'repo wants the repository path' });
    // `agent` (blocked-yellow-yields spec 7) arrives from a hook payload: held to an agent type's shape, never echoed.
    const agent = query.has('agent') ? query.get('agent') : undefined;
    if (agent !== undefined && !isAgentType(agent)) return sendJson(response, 400, { error: 'agent must be an agent type of up to 60 plain characters' });
    const lane = agent === undefined ? {} : { agent, coPilot: coPilotFor(repo) };
    return sendJson(response, 200, queueView(listItems(), repo, recordsFor(repo), { open: query.get('open') === '1', ...lane }));
  }

  /**
   * A gate2's landing for `pilot landing` (gate2-lands L8, L14): its state and, once settled, the
   * line its thread carries. A read beside `/api/tickets` for the same reason: it marks no reply delivered.
   */
  if (request.method === 'GET' && pathname === '/api/landing') {
    const id = query.get('id');
    const gate = listItems().find((item) => item.id === id);
    if (gate?.kind !== KIND_GATE2) return sendJson(response, 404, { error: `${id} is no gate2 on this deck` });
    const { state = 'none', line } = gate.landing ?? {};
    return sendJson(response, 200, typeof line === 'string' ? { state, line } : { state });
  }

  /**
   * The live usage figures the page shows (spec 11); polled not pushed, and an
   * absent file is not a failure — reasoned in full in `usage.mjs` (D16).
   *
   * `?run=` is which deck's context window is being asked about, and the page
   * sends the token the server itself put on its readout rather than anything
   * read off the address bar (L32) — a thread page has no `?run=` of its own and
   * is still a page of one deck. Read here and decided nowhere else, exactly as
   * `run` is on `/`: a value naming no deck is answered `ctx unknown`, never
   * another deck's figure.
   */
  if (request.method === 'GET' && pathname === '/api/usage') {
    return sendJson(response, 200, readUsage(query.get('run')));
  }

  if (isWrite && pathname === '/api/runs') {
    const { repo, pid, session } = await readJsonBody(request);
    const run = registerRun({ repo, pid, session });
    // The session a Start opened is up, so a later press there is judged by liveness (L3).
    clearStarting(run.repo);
    announceChange('run');
    // Registration is the one request only a plugin-enabled session makes, so it is the
    // one moment the daemon knows a human has started a pilot and may want to watch it
    // (D14). No page on `/events` means nobody is watching — a session parked in
    // `deck_wait` is not a page, which is what the split above exists for.
    if (browserCount() === 0) open();
    // The seq a session is told at registration is where its cursor starts, so an
    // answer the user typed before it opened does not come back as a fresh reply.
    return sendJson(response, 200, { run, seq: currentSeq() });
  }

  /**
   * A subagent's tool call, reported by `hooks/agent-roster.js` (spec 9, L8).
   *
   * A route and not a tool, deliberately: line 9's value is that the roster is
   * observed, and a `deck_agents` tool would put it in the agents' own hands.
   * The hook posts it the way it posts everything, over the HTTP path it already
   * has — so the ESM/CommonJS seam this package has refused to cross twice stays
   * uncrossed. The refusal is translated here the way `store.mjs` translates a
   * run's, so a malformed heartbeat is a 400 rather than a 500 and the lane, which
   * ignores every answer it gets, carries on regardless. Whether the page is told is
   * the roster's own decision and not this route's.
   */
  if (isWrite && pathname === '/api/agents') {
    const heartbeat = await readJsonBody(request);
    try {
      noteAgent(heartbeat);
      noteCoPilotAgent(heartbeat.cwd, heartbeat.agentId, heartbeat.agentType); // the co-pilot's id on its lane (handoff-no-wait L4)
    } catch (err) {
      if (err instanceof AgentRefusal) throw new DeckRefusal(err.message);
      throw err;
    }
    return sendJson(response, 200, { ok: true });
  }

  // A pilot session starting (the look's `start`, handoff-mod L13) or holding a hand-off (held-handoff L2): loopback
  // only and `isTrustedOrigin` above, so a cross-site page can do neither. A start releases the directory's co-pilot,
  // whose session is gone, and chains nothing (L12); the blue mark on its ticket leaves live (ticket-state-accents 1).
  if (isWrite && pathname === '/api/started') {
    const { repo } = await readJsonBody(request);
    if (typeof repo !== 'string' || repo.trim() === '') throw new DeckRefusal('repo must be the path of the repository whose pilot session started');
    const released = releaseCoPilot(repo);
    announceChange('started');
    return sendJson(response, 200, { released });
  }
  // A running gate or CI wait's gate hold (idle-nag-wait L1, L4), behind the bearer: the crew counts as seen in its
  // repository from the 200's headers until this request closes, however its holder ends.
  if (isWrite && pathname === '/api/crew-hold') {
    let release;
    try {
      release = holdCrewSeen(((await readJsonBody(request)) ?? {}).cwd);
    } catch (err) {
      throw err instanceof AgentRefusal ? new DeckRefusal(err.message) : err;
    }
    response.once('close', release);
    if (request.socket.destroyed) return release(); // a holder gone while its body was read has no close left to fire
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return response.flushHeaders();
  }
  // The TaskStop hook's let-go of a stopped `pilot wait` (idle-listen S6): its body is `releaseWaits`, behind the bearer.
  if (isWrite && pathname === '/api/release-wait') return sendJson(response, 200, releaseWaits(await readJsonBody(request)));

  if (isWrite && pathname === '/api/tool') {
    const { name, arguments: args } = await readJsonBody(request);
    if (response.destroyed && !WRITING_TOOLS.has(name)) return; // hung up before its turn: it would take replies nobody reads
    const result = await runTool(name, args, abortWhenHungUp(response));
    if (WRITING_TOOLS.has(name)) announceChange(`tool:${name}`); // a fixed tool name, never the request's text
    return sendJson(response, 200, result);
  }

  if (await mediaRoute(request, response, pathname, query)) return; // deck-media: the upload and the file GET, behind the guard above
  return send(response, 404, 'text/plain; charset=utf-8', 'no such page on the deck\n');
}

/**
 * A signal that fires when the session on the other end gives up on a parked wait.
 * It watches the *response*, not the request: a request emits `close` as soon as its
 * body has been read, which for every call here is immediately, so a wait hung on that
 * would abandon itself before it ever parked. A response emits `close` only when it is
 * finished or the connection went away underneath it, and while a wait is parked the
 * response is neither — so this fires exactly when the session has hung up.
 */
function abortWhenHungUp(response) {
  const controller = new AbortController();
  response.once('close', () => controller.abort());
  return controller.signal;
}

/**
 * Whether to answer this failure as JSON or as text. It runs *inside* the error handler,
 * which is the one place in the deck where a throw has nothing left to catch it — so it
 * parses defensively and calls anything it cannot read not-the-API. `route` has already
 * refused an unparseable target by the time this is reached; this is the second lock on
 * the same door, because the cost of being wrong here is the whole daemon.
 */
const isApi = (request) => {
  try {
    return new URL(request.url, deckUrl()).pathname.startsWith('/api/');
  } catch {
    return false;
  }
};

/**
 * `open` is the daemon's one composed-in dependency, and it is here rather than
 * imported by the route for one reason: the route's job at registration is to decide
 * *whether* to open a browser, and a test of that decision must never be able to start
 * one. The daemon passes nothing and gets `openDeck`. `start` is the same seam for
 * the Start route (L7): the only session the daemon starts is the visible one a
 * press on Start asks for (ADR 0050, superseding ADR 0039 in part). `land` is the seam for a
 * gate2's Sign off, which starts `pilot land` (ADR 0111); tests inject a spawn through it. `exit` is the daemon's shutdown, which `POST /api/exit` runs (L3).
 */
export function createDeckHttpServer({ secret, open = openDeck, start = startSession, land = startLanding, summon = summonExplorer, exit = () => {} } = {}) {
  const guard = deckGuard(secret);
  // A hand-off posted before the daemon started still crosses on a page that is open now.
  armHandoffs();
  return http.createServer((request, response) => {
    markRequest(request, noFraming(response));
    route(request, response, open, start, land, exit, guard, summon).catch((err) => {
      logRefusal(request, err);
      if (err instanceof UnsupportedMediaType) {
        return sendJson(response, 415, { error: err.message });
      }
      if (err instanceof DeckRefusal) {
        return isApi(request)
          ? sendJson(response, 400, { error: err.message })
          : send(response, 400, 'text/plain; charset=utf-8', `${err.message}\n`);
      }
      // Loopback-only and single-user (A4, A6), so the error's own message is no disclosure, and it alone tells the
      // human what to do: "move the corrupt store aside" beats "the deck could not handle that".
      const why = err?.message || 'the deck could not handle that';
      return isApi(request)
        ? sendJson(response, 500, { error: why })
        : send(response, 500, 'text/plain; charset=utf-8', `${why}\n`);
    });
  });
}
