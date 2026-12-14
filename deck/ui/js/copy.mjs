/*
 * A Copy press puts its block on the clipboard (fewest-user-steps spec 9, L10).
 * The text is the button's `data-copy`, which the renderer wrote from the
 * stored source (the fence's lines, or a Human step's span), never from what
 * the page drew. Nothing is written but on a press: one click listener on the
 * document, so a block a live update swaps in is covered without a rebind.
 * `install(env)` reads its globals off `env` and nothing else (L11).
 */

var SHOWN_MS = 1500;

export function install(env) {
  var document = env.document;

  function say(button, word) {
    button.textContent = word;
    env.setTimeout(function () {
      button.textContent = 'Copy';
    }, SHOWN_MS);
  }

  document.addEventListener('click', function (event) {
    var button = event.target && event.target.closest ? event.target.closest('button.copy') : null;
    if (!button || !button.hasAttribute('data-copy')) return;
    var clipboard = env.navigator && env.navigator.clipboard;
    // No clipboard API (an insecure origin): the button says so rather than looking like it worked.
    if (!clipboard) return say(button, 'Copy failed');
    clipboard.writeText(button.getAttribute('data-copy')).then(
      function () {
        say(button, 'Copied');
      },
      function () {
        say(button, 'Copy failed');
      },
    );
  });
}
