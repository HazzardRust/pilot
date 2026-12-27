/*
 * A ticket's arrows move it in place (ticket-making spec 7, amended at Gate 2):
 * "every time i rearrange one of the tickets, the page reloads. i want it to feel
 * smoother." The arrow's form still posts `/move` and takes a 303 when there is
 * no script; here the same fields go over `fetch`, and the change the deck
 * announces redraws the tickets panel the way every other change does (D1).
 * `settle` is `live.mjs`'s, as it is for a reply.
 */

import { forEach } from './dom.mjs';
import { notTaken, resend, unrefuse } from './inplace.mjs';

export function install(env, settle) {
  var document = env.document;
  var fetch = env.fetch;
  var URLSearchParams = env.URLSearchParams;

  document.addEventListener('submit', function (event) {
    var form = event.target;
    var pressed = event.submitter;
    var action = form && form.getAttribute('action');
    if (action !== '/move' || !pressed || pressed.name !== 'direction') return;
    event.preventDefault();
    // A refusal is said on the ticket's row: the form is `display: contents` in the column of arrows.
    var row = form.closest('li') || form;
    unrefuse(row);

    // Every field the form would have sent, `back` included, and the button pressed.
    var body = new URLSearchParams();
    forEach(form.querySelectorAll('input[name], textarea[name]'), function (field) {
      body.append(field.name, field.value);
    });
    if (pressed && pressed.name) body.append(pressed.name, pressed.value);

    fetch(action, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      redirect: 'manual',
    })
      .then(function (answer) {
        // The arrow keeps the focus, which holds the redraw off the message.
        if (answer.type !== 'opaqueredirect' && !answer.ok) return notTaken(document, answer, form, pressed, row);
        // Nothing focused holds the panel's redraw back.
        pressed.blur();
        settle();
      }, function () {
        // Only a fetch that failed is posted again, as in `reply.mjs`.
        resend(document, form, pressed);
      });
  });
}
