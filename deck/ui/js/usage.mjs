/*
 * The usage line in the header, `ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h`,
 * polled from `/api/usage` and patched in rather than pushed — reasoned in full in
 * `deck/usage.mjs`, the daemon's half (D16). The words, figures and bands arrive
 * decided (`hooks/lib/usage-line.js`); this only draws them.
 *
 * `install(env)` reads the page's globals off `env` and nothing else (L11): the
 * window in the browser, `aSandbox(...)` in `deck/test/usage.test.mjs`, which
 * imports this file.
 */

import { forEach } from './dom.mjs';

export function install(env) {
  var document = env.document;
  var fetch = env.fetch;
  var setInterval = env.setInterval;

  var USAGE_EVERY = 30000;

  /**
   * Which deck this page is of, as the server worked it out. It is on the
   * readout and not in the address because a thread page has no `?run=` of its
   * own and is still a page of exactly one deck (L32) — and because the server
   * has already resolved which tab the page belongs to, so asking again here
   * would be a second place for that answer to live. A page of no deck, which
   * is the overview, carries no token and has no `ctx` segment to fill.
   */
  // The readout is looked up on each poll, never held: a move in place (handoff-failed-confirm S6)
  // can put another page's header, and its readout, on the page.
  var usageUrl = function () {
    var block = document.querySelectorAll('.usage[data-run]')[0];
    return block ? '/api/usage?run=' + encodeURIComponent(block.dataset.run) : '/api/usage';
  };

  var UNKNOWN = { pct: null, band: null, detail: null, until: null };

  /** One segment, in the elements `renderUsage` drew for it: the percentage in its band, the rest grey. */
  var draw = function (shown, segment) {
    var pct = shown.querySelector('strong');
    pct.textContent = segment.pct === null ? '' : segment.pct;
    pct.className = segment.pct === null ? '' : 'usage-' + segment.band;
    var rest = segment.pct === null ? 'unknown' : segment.detail === null ? '' : ' ' + segment.detail;
    shown.querySelector('span').textContent = rest;
    // On the element, so a segment `live.mjs` carries to another page still ends on time.
    if (segment.until === null) delete shown.dataset.until;
    else shown.dataset.until = segment.until;
  };

  var fill = function (line) {
    forEach(document.querySelectorAll('[data-usage]'), function (shown) {
      forEach(line, function (segment) {
        if (segment.key === shown.dataset.usage) draw(shown, segment);
      });
    });
  };

  /** A segment past its `until` is no longer true, whether or not the deck is there to say so. */
  var expire = function () {
    forEach(document.querySelectorAll('[data-usage]'), function (shown) {
      if (Number(shown.dataset.until) <= Date.now()) draw(shown, UNKNOWN);
    });
  };

  /**
   * One ask. A failure leaves the line where it is rather than blanking it:
   * the deck going away for a moment, or answering something with no line in
   * it, is not news that the user's allowance is unknown. An answer for a tab
   * the page has since left is dropped, or its ctx would be drawn as another's.
   */
  var askUsage = function () {
    var url = usageUrl();
    fetch(url)
      .then(function (answer) {
        return answer.json();
      })
      .then(function (usage) {
        if (Array.isArray(usage.line) && url === usageUrl()) fill(usage.line);
      })
      .catch(function () {
        // Kept, not blanked. See above.
      });
  };

  // A page with no readout asks for nothing and sets no timer. Nothing the deck
  // serves is such a page, but a refusal and the daemon's error page are, and
  // neither should start a poll that has nowhere to put its answer.
  if (document.querySelectorAll('[data-usage]').length) {
    askUsage();
    setInterval(function () {
      expire();
      askUsage();
    }, USAGE_EVERY);
  }

  return { ask: askUsage };
}
