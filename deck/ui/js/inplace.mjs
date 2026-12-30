/*
 * A press posted in place (handoff-failed-confirm S4, spec 8, L2, ADR 0016). A
 * form opts in with `data-in-place` and nothing else: its submit is fetched with
 * its fields instead of navigating, and the change the deck announces redraws
 * the region through `live.mjs`. Nothing here draws the result. Generalised from
 * `reply.mjs`'s option press, which keeps its own path.
 *
 * With no script the form posts as it always has (A3), so every route this
 * reaches already answers a navigation; a 303 is read as taken, unfollowed.
 *
 * A press that changes which page this is (S6: Create, Make tickets, Add deck,
 * Remove) opts in with `data-in-place="move"`: its 303 is followed, the address
 * moves to where it landed and `refresh` (`live.mjs`'s) reads that page in, as
 * `navigate.mjs` does for a tab. Any other press the deck took runs `settle`.
 */

import { forEach } from './dom.mjs';
import { dropFiles, pasteFiles, sentFiles, unsentFiles, uploading } from './media.mjs';

/**
 * The form posted for real, the submitter carried as a hidden field because
 * `form.submit()` sends none. Only reached when the press could not be delivered
 * or was refused, so the user reads the deck's reason on its own page. A form
 * holding a file attached since the press (`sent` is the ids that went) is not
 * posted, since the page load would lose the file: it says so and `kept` runs.
 */
export function resend(document, form, pressed, sent, kept) {
  if (unsentFiles(form, sent)) {
    say(document, form, 'Your reply may not have got through. Your words and files are still here, so you can send it again.');
    if (kept) kept();
    return;
  }
  if (pressed && pressed.name) {
    var field = document.createElement('input');
    field.type = 'hidden';
    field.name = pressed.name;
    field.value = pressed.value;
    form.appendChild(field);
  }
  form.submit();
}

/**
 * The forms whose press is on its way, one set for every script that posts a form: a second submit from one is dropped,
 * not posted. A double press must not ask the deck twice (Start opens two windows), and a thread's Send and its options
 * (`reply.mjs`) carry the same words and files.
 */
export var flying = new WeakSet();

/** The start of the refusal `stale-save.mjs` words (deck-in-memory L9). */
var STALE = 'Not saved: ';

/** Hides the refusal an earlier press left in `at`. */
export function unrefuse(at) {
  var note = at.querySelector('.refused');
  if (note) note.hidden = true;
}

function say(document, at, words) {
  var note = at.querySelector('.refused');
  if (!note) {
    note = document.createElement('p');
    note.classList.add('refused');
    note.role = 'alert';
    at.appendChild(note);
  }
  note.textContent = words;
  note.hidden = false;
}

/**
 * A press the deck answered without taking it. After a save at the same moment
 * what is drawn is still right and the press only has to be made again, so the
 * refusal is said in `at` and `kept` runs; it is never posted again here. Any
 * other refusal is about what the page shows, and posting for real is what draws
 * it afresh, unless that would lose a file (`resend`).
 */
export function notTaken(document, answer, form, pressed, at, kept, sent) {
  if (answer.status !== 400) return resend(document, form, pressed, sent, kept);
  return answer.text().then(
    function (why) {
      if (why.indexOf(STALE) !== 0 && !unsentFiles(form, sent)) return resend(document, form, pressed, sent, kept);
      say(document, at, 'The deck refused that press: ' + why.trim());
      if (kept) kept();
    },
    function () {
      resend(document, form, pressed, sent, kept);
    },
  );
}

export function install(env, refresh, settle) {
  var document = env.document;
  var history = env.history;
  var fetch = env.fetch;
  var URLSearchParams = env.URLSearchParams;

  /**
   * Whether a native post would send `field`: never a disabled one or a button
   * (only the submitter goes, appended apart), a box or a radio only ticked.
   */
  var sent = function (field) {
    var type = (field.getAttribute('type') || '').toLowerCase();
    if (field.disabled || !field.name || /^(submit|button|reset|image|file)$/.test(type)) return false;
    return (type !== 'checkbox' && type !== 'radio') || field.checked === true;
  };

  // A reply box takes dropped files from the first drag over it (deck-media S1); a box a swap redrew is taken the same way.
  document.addEventListener('dragover', function (event) {
    var form = event.target && typeof event.target.closest === 'function' ? event.target.closest('form[action="/reply"]') : null;
    if (!form) return;
    event.preventDefault(); // this first drag's drop is allowed; the form's own listeners take every one after
    dropFiles(form);
  });
  // A paste takes the same way (paste-files S1), and may come before any drag; what it does not take is the box's own.
  document.addEventListener('paste', function (event) {
    var form = event.target && typeof event.target.closest === 'function' ? event.target.closest('form[action="/reply"]') : null;
    if (!form) return;
    dropFiles(form);
    if (pasteFiles(form, event.clipboardData)) event.preventDefault();
  });

  document.addEventListener('submit', function (event) {
    var form = event.target;
    // A trigger's first press is `confirm.mjs`'s, which has already called it off (L4).
    if (event.defaultPrevented || !form || form.getAttribute('data-in-place') === null) return;
    event.preventDefault();
    // Send waits on the files still going up (deck-media E6); its button is off until they land.
    if (flying.has(form) || uploading(form)) return;
    flying.add(form);
    unrefuse(form);
    var pressed = event.submitter;

    var body = new URLSearchParams();
    forEach(form.querySelectorAll('input[name], textarea[name], select[name]'), function (field) {
      if (sent(field)) body.append(field.name, field.value);
    });
    if (pressed && pressed.name) body.append(pressed.name, pressed.value);

    // The pressed button holds the focus, and a region holding the focus is one
    // `live.mjs` skips: let go first, so the change this press announces redraws it.
    if (pressed) pressed.blur();
    var move = form.getAttribute('data-in-place') === 'move';

    fetch(form.getAttribute('action'), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      // The 303 is where a navigating browser would go next; unfollowed it is an
      // opaque answer with no status, which is what a press the deck took looks like.
      // A move follows it instead, to read where the deck landed it.
      redirect: move ? 'follow' : 'manual',
    }).then(
      function (answer) {
        flying.delete(form);
        // A followed redirect is the deck's own word that it took the POST, whatever the page after it answered.
        // A typed reply keeps its words and choices when it is refused: nothing else to let go of.
        if (answer.type !== 'opaqueredirect' && !answer.redirected && !answer.ok) return notTaken(document, answer, form, pressed, form, null, body.get('files'));
        if (!move) {
          // A typed reply is sent, so its box empties as a reloaded page's would; `settle` (`live.mjs`'s)
          // takes the redraw the focus held back, drawing the reply above it (handoff-failed-confirm L8).
          forEach(form.querySelectorAll('textarea'), function (box) {
            box.value = '';
          });
          sentFiles(form, body.get('files')); // the files it carried leave the box with the words
          return settle();
        }
        if (answer.redirected) history.pushState(null, '', answer.url);
        refresh();
      },
      // A fetch that never arrived is posted again; a throw after the answer is not. A move's
      // landing dropped after the deck took the POST looks the same here and is posted again
      // too: rarer than a dropped POST, whose loss would say nothing at all.
      function () {
        flying.delete(form);
        resend(document, form, pressed, body.get('files'));
      },
    );
  });
}
