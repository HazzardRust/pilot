/*
 * A page's media (deck-media; ADR 0297): files dropped on a reply box or pasted into it, the players, and the viewer,
 * each under its own comment.
 *
 * Files on a reply box (spec 1, §2a E3 E5 E6 E7 E15 E18). `dropFiles(form)` makes a reply form take drops, and
 * `pasteFiles` hands it what a paste holds: each file gets a chip under the box (name, size, state), uploads at once to `POST /api/media`, and
 * once taken its id joins the hidden `files` field the reply posts. A refused chip turns red with the deck's own
 * sentence and a Remove; the other chips still send. While any upload runs, Send looks off and says how far along it is;
 * it keeps the focus, and the submit handlers drop its press.
 *
 * It reads its globals off the form's own document and window, never a page-wide one, so a test hands it a stand-in
 * form (`deck/test/media-drop.test.mjs`). Names are only ever set as text, never as markup.
 */

/** Pasted text over this many bytes of UTF-8 becomes a file: the size up to which an agent gets a text file whole (`media-lines.mjs`). */
export var LONG_TEXT = 4096;
/** The deck's largest file (`media-limits.mjs`): one over it is refused here, before any of it is sent. */
export var MAX_BYTES = 52428800;
var MAX_FILES = 4;
var FOLDER = "Folders can't be attached; drop the files inside.";
var TOO_MANY = 'A reply takes at most 4 files.';
var UNREAD = 'A file could not be read. Paste or drop it again.';

var sizeLabel = function (bytes) {
  return bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
};

var stateOf = function (form) {
  return form.deckMedia;
};

/** Whether any of this form's files is still on its way up: Send waits on it (E6). */
export function uploading(form) {
  var state = stateOf(form);
  if (!state) return false;
  for (var at = 0; at < state.chips.length; at += 1) if (state.chips[at].state === 'uploading') return true;
  return false;
}

/** Whether the box holds a file that `sent`, the ids a reply carried, does not name: loading the page would lose it. */
export function unsentFiles(form, sent) {
  var state = stateOf(form);
  var ids = String(sent || '').split(',');
  return Boolean(state) && state.chips.some(function (chip) {
    return chip.file && ids.indexOf(chip.id) === -1;
  });
}

/**
 * The chips whose ids a reply just carried, taken away; a chip dropped while it was in flight stays for the next (E6). A
 * refused one goes too: left in the box, it would hold back the redraw that shows the reply (`live.mjs`).
 */
export function sentFiles(form, sent) {
  var state = stateOf(form);
  if (!state) return;
  var ids = String(sent || '').split(',');
  state.chips.slice().forEach(function (chip) {
    if (chip.state === 'refused' || ids.indexOf(chip.id) !== -1) remove(state, chip);
  });
  state.note.textContent = '';
}

function remove(state, chip) {
  var at = state.chips.indexOf(chip);
  if (at !== -1) state.chips.splice(at, 1);
  // A file removed on its way up is called off, so the deck deletes its `.part` rather than keep an unsent file.
  if (chip.abort) chip.abort.abort();
  if (chip.el.parentNode) chip.el.parentNode.removeChild(chip.el);
  sync(state);
}

/** Whether the box holds all the files a reply takes, which the note then says (E3). */
function full(state) {
  var held = state.chips.filter(function (chip) {
    return chip.state !== 'refused';
  }).length;
  state.note.textContent = held >= MAX_FILES ? TOO_MANY : '';
  return held >= MAX_FILES;
}

/** The hidden field, the box's `required`, and Send, from the chips as they stand. */
function sync(state) {
  var taken = [];
  var flying = 0;
  state.chips.forEach(function (chip) {
    if (chip.state === 'done') taken.push(chip.id);
    if (chip.state === 'uploading') flying += 1;
  });
  state.field.value = taken.join(',');
  // A reply of files alone needs no words (E17), so the box stops asking for them while a file is attached.
  if (state.box) {
    if (taken.length || flying) state.box.removeAttribute('required');
    else if (state.boxRequired) state.box.setAttribute('required', '');
  }
  if (state.send) {
    // Looks off but keeps the focus: past a disabled Send, Tab lands on Remove (paste-files spec 8). The submit handlers refuse the press by `uploading`.
    if (flying > 0) state.send.setAttribute('aria-disabled', 'true');
    else state.send.removeAttribute('aria-disabled');
    state.send.textContent = flying > 0 ? 'Uploading ' + (taken.length + 1) + ' of ' + (taken.length + flying) + '…' : state.sendLabel;
  }
  // A question's options wait too; only those this upload turned off come back on, so a locked option stays locked.
  if (flying > 0) {
    state.options.forEach(function (button) {
      if (button.disabled) return;
      button.disabled = true;
      state.held.push(button);
    });
  } else {
    state.held.forEach(function (button) {
      button.disabled = false;
    });
    state.held = [];
  }
}

function paint(state, chip, why, retry) {
  var document = state.document;
  chip.el.setAttribute('data-state', chip.state);
  chip.why.textContent = why || '';
  while (chip.actions.firstChild) chip.actions.removeChild(chip.actions.firstChild);
  if (retry) {
    var again = document.createElement('button');
    again.type = 'button';
    again.textContent = 'Retry';
    again.addEventListener('click', function () {
      if (!full(state)) send(state, chip);
    });
    chip.actions.appendChild(again);
  }
  var off = document.createElement('button');
  off.type = 'button';
  off.textContent = 'Remove';
  off.addEventListener('click', function () {
    remove(state, chip);
  });
  chip.actions.appendChild(off);
  sync(state);
}

function chipFor(state, name, size) {
  var document = state.document;
  var el = document.createElement('li');
  el.className = 'chip';
  var label = document.createElement('span');
  label.className = 'chip-name';
  label.textContent = name;
  el.appendChild(label);
  if (size !== null) {
    var weight = document.createElement('span');
    weight.className = 'chip-size';
    weight.textContent = sizeLabel(size);
    el.appendChild(weight);
  }
  var why = document.createElement('span');
  why.className = 'chip-why';
  el.appendChild(why);
  var actions = document.createElement('span');
  actions.className = 'chip-actions';
  el.appendChild(actions);
  state.list.appendChild(el);
  var chip = { el: el, why: why, actions: actions, name: name, size: size, state: 'refused', id: null, file: null };
  state.chips.push(chip);
  return chip;
}

function refuse(state, name, size, why) {
  var chip = chipFor(state, name, size);
  paint(state, chip, why, false);
}

function send(state, chip) {
  var item = state.item ? state.item.value : '';
  var stopped = 'Upload of ' + chip.name + ' stopped.';
  chip.state = 'uploading';
  chip.abort = state.AbortController ? new state.AbortController() : null;
  paint(state, chip, 'Uploading…', false);
  state
    .fetch('/api/media?item=' + encodeURIComponent(item) + '&name=' + encodeURIComponent(chip.name), {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: chip.file,
      signal: chip.abort ? chip.abort.signal : undefined,
    })
    .then(function (answer) {
      return answer.json().then(
        function (said) {
          return { ok: answer.status === 201, said: said };
        },
        function () {
          return { ok: false, said: {} };
        },
      );
    })
    .then(
      function (got) {
        chip.abort = null;
        if (state.chips.indexOf(chip) === -1) return; // removed while it flew
        if (got.ok && got.said && typeof got.said.id === 'string') {
          chip.state = 'done';
          chip.id = got.said.id;
          return paint(state, chip, '', false);
        }
        chip.state = 'refused';
        // The deck's own sentence when it gave one (E15 among them), else the stop the user can retry (E7).
        var why = got.said && typeof got.said.error === 'string' ? got.said.error : stopped;
        paint(state, chip, why, why === stopped);
      },
      function () {
        if (state.chips.indexOf(chip) === -1) return;
        chip.state = 'refused';
        paint(state, chip, stopped, true);
      },
    );
}

/** What one drop holds: each a file, a folder the browser says is one (E5), or a file it lists and cannot hand over. */
function droppedOf(transfer) {
  var found = [];
  var items = transfer && transfer.items;
  if (items && items.length) {
    for (var at = 0; at < items.length; at += 1) {
      var item = items[at];
      if (item.kind !== 'file') continue;
      var entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      var file = item.getAsFile();
      if (entry && entry.isDirectory) found.push({ folder: true, name: (file && file.name) || entry.name });
      else found.push(file ? { file: file } : { unread: true });
    }
    return found;
  }
  var files = (transfer && transfer.files) || [];
  for (var index = 0; index < files.length; index += 1) found.push({ file: files[index] });
  return found;
}

function take(state, found) {
  state.note.textContent = '';
  var unread = false;
  found.forEach(function (dropped) {
    if (dropped.unread) return void (unread = true);
    if (dropped.folder) return refuse(state, dropped.name, null, FOLDER);
    var file = dropped.file;
    var same = state.chips.some(function (chip) {
      return chip.state !== 'refused' && chip.file && chip.file.name === file.name && chip.file.size === file.size && chip.file.lastModified === file.lastModified;
    });
    if (same) return refuse(state, file.name, file.size, file.name + ' is already attached.');
    if (file.size > MAX_BYTES) return refuse(state, file.name, file.size, file.name + ' is ' + sizeLabel(file.size) + '. Files can be at most ' + sizeLabel(MAX_BYTES) + '.');
    if (full(state)) return; // a fifth is not uploaded at all
    var chip = chipFor(state, file.name, file.size);
    chip.file = file;
    send(state, chip);
  });
  if (unread) state.note.textContent = (state.note.textContent + ' ' + UNREAD).trim();
}

/** `<stem>-<n><ext>`, n the first number no chip of the box uses (paste-files A7). */
function pastedName(state, stem, ext) {
  var n = 1;
  var used = function (chip) {
    return chip.name === stem + '-' + n + ext;
  };
  while (state.chips.some(used)) n += 1;
  return stem + '-' + n + ext;
}

/**
 * A paste into a reply box (paste-files spec 1-3), on a form `dropFiles` made ready. True when it took the paste, which
 * the caller then keeps from the box. Copied files go the drop's way. A copied picture has no name of its own, and every
 * browser calls it `image.png`: beside text (copied cells) the text wins (A5), unless that text is the file's own name,
 * as macOS writes it. Text wins over files the browser cannot hand over too. Text over LONG_TEXT becomes a file.
 */
export function pasteFiles(form, transfer) {
  var state = stateOf(form);
  if (!state || !transfer) return false;
  var view = state.document.defaultView;
  var copied = droppedOf(transfer);
  var text = transfer.getData('text/plain');
  var read = copied.filter(function (one) {
    return !one.unread;
  });
  var picture = read.length === 1 && read[0].file && read[0].file.name === 'image.png' ? read[0].file : null;

  if (copied.length && !(text && (!read.length || (picture && text !== picture.name)))) {
    if (picture && !text) read[0].file = new view.File([picture], pastedName(state, 'pasted-image', '.png'), { type: picture.type, lastModified: picture.lastModified });
    take(state, copied);
    return true;
  }
  if (!text || new view.Blob([text]).size <= LONG_TEXT) return false;
  take(state, [{ file: new view.File([text], pastedName(state, 'pasted-text', '.txt'), { type: 'text/plain' }) }]);
  return true;
}

/*
 * Players (deck-media S5, spec 3, §2a E9 E10 E11, A11). `render-media.mjs` draws each picture and player in a
 * `<figure data-media="<id>">` holding its two quiet boxes, hidden.
 */

/** Whether a figure's player has been touched: playing, played, loaded, or already showing a box. */
var started = function (figure) {
  if (figure.hasAttribute('data-state')) return true;
  var media = figure.querySelector('audio, video');
  return Boolean(media) && (!media.paused || media.currentTime > 0 || media.readyState > 0);
};

/**
 * A page update must not stop a player (spec 3): each `[data-media]` node in `old` that has been started, or that holds
 * the focus, replaces its
 * twin, the node with the same id in the same order, in `next`, which is then what the page shows. A node is moved,
 * never copied, so what it is playing and where go with it; one never played is left for the fresh copy.
 */
export function keepMedia(old, next) {
  var twins = {};
  var listed = next.querySelectorAll('[data-media]');
  for (var at = 0; at < listed.length; at += 1) {
    var id = listed[at].getAttribute('data-media');
    if (!Object.prototype.hasOwnProperty.call(twins, id)) twins[id] = [];
    twins[id].push(listed[at]);
  }
  var focused = old.ownerDocument && old.ownerDocument.activeElement;
  var playing = old.querySelectorAll('[data-media]');
  for (var index = 0; index < playing.length; index += 1) {
    var node = playing[index];
    var mine = node.getAttribute('data-media');
    var twin = Object.prototype.hasOwnProperty.call(twins, mine) ? twins[mine].shift() : undefined;
    if (twin && (started(node) || (focused && node.contains(focused)))) twin.parentNode.replaceChild(node, twin);
  }
}

/**
 * The players' two behaviours, on the whole document so a figure an update brings in needs nothing of its own: a focused
 * player steps by keys (E11), and a file that will not load asks the deck why, by HEAD: 404 is a file cleanup removed
 * (E9), anything else one that is there and will not play (E10). A load error does not bubble, so it is heard on the way
 * down. Firefox raises none for a video whose pictures it cannot decode: it jumps to the end, still black, so a video that
 * ends without one picture is asked about too.
 */
export function watchPlayers(document, fetch) {
  // A long recording is walked by keys on its focused player (E11): arrows step 5 s, PageUp and PageDown a minute.
  // Heard on the way down, so the browser's own step (Chromium moves 1% of the length) is called off before it runs.
  // In the viewer the arrows change the item instead (`watchViewer`).
  var STEPS = { ArrowLeft: -5, ArrowRight: 5, PageUp: 60, PageDown: -60 };
  document.addEventListener('keydown', function (event) {
    var media = event.target;
    var step = Object.prototype.hasOwnProperty.call(STEPS, event.key) ? STEPS[event.key] : 0;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return; // Alt+Left is the browser's Back
    if (!step || !media || !media.matches || !media.matches('audio, video') || !media.closest('[data-media]')) return;
    if (event.key.indexOf('Arrow') === 0 && media.closest('.viewer')) return;
    event.preventDefault();
    var end = Number.isFinite(media.duration) ? media.duration : Infinity;
    media.currentTime = Math.min(end, Math.max(0, media.currentTime + step));
  }, true);
  var failed = function (event) {
    var target = event.target;
    var figure = target && target.closest && target.matches && target.matches('audio, video, img') ? target.closest('[data-media]') : null;
    if (!figure || figure.hasAttribute('data-state')) return;
    var show = function (state) {
      figure.setAttribute('data-state', state);
    };
    fetch(target.getAttribute('src'), { method: 'HEAD' }).then(
      function (answer) {
        show(answer.status === 404 ? 'removed' : 'broken');
      },
      function () {
        show('broken');
      },
    );
  };
  document.addEventListener('error', failed, true);
  document.addEventListener('ended', function (event) {
    var video = event.target;
    // No width is a file of sound alone, which has no picture to miss.
    if (video.videoWidth && video.getVideoPlaybackQuality().totalVideoFrames === 0) failed(event);
  }, true);
}

/**
 * The one viewer (deck-media S16, spec 16, 17): a picture's click or a video's bigger-view button opens its figure in a
 * `<dialog>` above the dimmed page. A picture is copied in. A video is moved in, the node itself in one step, so it plays
 * on, and a copy holds its place; the dialog is outside every live region, so an update redraws the page under it and
 * never the video. Closing puts the video where the page now draws that file.
 *
 * Two arrows, and the Left and Right keys, step through the pictures and videos of the part of the page the open one came
 * from (walkthrough-pictures spec 7-10). A step pauses a video and puts it home before the next figure opens, so coming
 * back finds the same node at its place. Returns its close, for a move in place, and `redrawn`, for a page update: a new
 * message can give the open figure a neighbour.
 */
export function watchViewer(document) {
  var dialog = null;
  var stage = null; // where the open figure sits, between the arrows
  var previous = null;
  var next = null;
  var shown = null; // the open figure: its media id, its part of the page, which figure of that id there it is, and whether it was moved

  /** The pictures and videos of one part of the page, in order; a file can be in the thread and in the chat at once. */
  var figuresIn = function (live) {
    var all = document.querySelectorAll((live ? '[data-live="' + live + '"] ' : '') + '[data-media]');
    return Array.prototype.filter.call(all, function (figure) {
      return figure.matches('.image, .video') && !dialog.contains(figure);
    });
  };

  var sameFile = function (live, id) {
    return figuresIn(live).filter(function (figure) {
      return figure.getAttribute('data-media') === id;
    });
  };

  /** The page's own figure of the open one: a picture itself, or the copy that holds a video's place. */
  var homeOf = function (one) {
    var here = sameFile(one.live, one.id);
    return here[one.at] || here[0];
  };

  var neighbour = function (by) {
    var all = figuresIn(shown.live);
    var at = all.indexOf(homeOf(shown));
    return at === -1 ? undefined : all[at + by];
  };

  /** An arrow with nowhere to go is not drawn. */
  var drawArrows = function () {
    if (!shown) return;
    previous.hidden = !neighbour(-1);
    next.hidden = !neighbour(1);
  };

  /** Empties the viewer, a video going back to its place, and answers with the page's own figure. */
  var putBack = function () {
    var was = shown;
    shown = null;
    var figure = stage.querySelector('[data-media]');
    var home = homeOf(was);
    if (was.moved && home) {
      home.parentNode.replaceChild(figure, home);
      return figure;
    }
    figure.parentNode.removeChild(figure); // a picture's copy, or a video whose thread has left the page
    return home;
  };

  var close = function () {
    if (!shown) return;
    var home = putBack();
    if (dialog.open) dialog.close();
    var opener = home && home.querySelector('.bigger, a.image');
    if (opener) opener.focus({ preventScroll: true });
  };

  var step = function (by) {
    var to = neighbour(by);
    if (!to) return;
    if (shown.moved) stage.querySelector('video').pause();
    putBack();
    show(to);
    // A picture takes no focus, so it goes to the arrow just used, or at an end to the other one.
    var pressed = by < 0 ? previous : next;
    if (!shown.moved) (pressed.hidden ? (by < 0 ? next : previous) : pressed).focus();
  };

  var arrow = function (by, sign, label) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = by < 0 ? 'previous' : 'next';
    button.textContent = sign;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', function () {
      step(by);
    });
    return button;
  };

  var build = function () {
    dialog = document.createElement('dialog');
    dialog.className = 'viewer';
    var inside = document.createElement('div');
    var off = document.createElement('button');
    off.type = 'button';
    off.className = 'close';
    off.textContent = 'Close';
    off.addEventListener('click', close);
    previous = arrow(-1, '←', 'Previous picture or video');
    stage = document.createElement('div');
    stage.className = 'stage';
    next = arrow(1, '→', 'Next picture or video');
    [off, previous, stage, next].forEach(function (part) {
      inside.appendChild(part);
    });
    dialog.appendChild(inside);
    // A press on the dimmed page closes it, by the browser's own rule: a seek dragged off the video and let go there does not.
    dialog.setAttribute('closedby', 'any');
    // A close the browser made itself, which is announced late: a viewer opened again since is left alone.
    dialog.addEventListener('close', function () {
      if (!dialog.open) close();
    });
    document.body.appendChild(dialog);
  };

  var show = function (figure) {
    var id = figure.getAttribute('data-media');
    var region = figure.closest('[data-live]');
    var live = region && region.getAttribute('data-live');
    var copy = figure.cloneNode(true);
    shown = { id: id, live: live, at: sameFile(live, id).indexOf(figure), moved: figure.matches('.player') };
    if (shown.moved) figure.parentNode.replaceChild(copy, figure);
    stage.appendChild(shown.moved ? figure : copy);
    dialog.setAttribute('aria-label', figure.querySelector('.player-name').textContent);
    drawArrows();
    if (!dialog.open) dialog.showModal();
    // Space on a video just opened pauses it, where on Close it would shut the viewer.
    if (shown.moved) figure.querySelector('video').focus();
  };

  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button || event.metaKey) return;
    if (event.ctrlKey || event.shiftKey || event.altKey) return; // a new tab or window is the browser's
    var opener = event.target && event.target.closest ? event.target.closest('[data-media] .bigger, [data-media] a.image') : null;
    if (!opener) return;
    event.preventDefault();
    if (shown) return;
    if (!dialog) build();
    show(opener.closest('[data-media]'));
  });
  // Heard on the way down and called off, or the thread page's own Escape (`escape.mjs`) would leave the thread.
  document.addEventListener('keydown', function (event) {
    if (!shown) return;
    var by = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (by && (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)) return; // Alt+Left is the browser's Back
    if (!by && event.key !== 'Escape') return;
    event.preventDefault();
    if (by) step(by);
    else close();
  }, true);
  return { close: close, redrawn: drawArrows };
}

/** Make `form` take dropped files. Safe to call again: a form already taking drops is left as it is. */
export function dropFiles(form) {
  if (!form || stateOf(form)) return;
  var document = form.ownerDocument;
  var view = document.defaultView;
  var list = document.createElement('ul');
  list.className = 'chips';
  var note = document.createElement('p');
  note.className = 'chips-note';
  var field = document.createElement('input');
  field.type = 'hidden';
  field.name = 'files';
  field.value = '';
  var box = form.querySelector('textarea');
  // A question draws its options (`name="choice"`) before Send, the first submit button with no name (E6); the chat's Send is a `choice` with no value.
  var send = null;
  var options = [];
  var buttons = form.querySelectorAll('button[type="submit"]');
  for (var at = 0; at < buttons.length; at += 1) {
    if (buttons[at].name === 'choice' && buttons[at].value) options.push(buttons[at]);
    else if (!send && !buttons[at].value) send = buttons[at];
  }
  // After the send row, so Tab from the box meets the send buttons before a chip's Remove (paste-files spec 8); `deck.css` draws them above it.
  form.appendChild(field);
  form.appendChild(list);
  form.appendChild(note);
  var state = {
    document: document,
    fetch: function (url, options) {
      return view.fetch(url, options);
    },
    AbortController: view.AbortController,
    chips: [],
    list: list,
    note: note,
    field: field,
    item: form.querySelector('input[name="id"]'),
    box: box,
    boxRequired: Boolean(box && box.hasAttribute('required')),
    send: send,
    sendLabel: send ? send.textContent : '',
    options: options,
    held: [],
  };
  form.deckMedia = state;

  var holdsFiles = function (event) {
    var types = (event.dataTransfer && event.dataTransfer.types) || [];
    for (var at = 0; at < types.length; at += 1) if (types[at] === 'Files') return true;
    return false;
  };
  form.addEventListener('dragover', function (event) {
    if (!holdsFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    form.setAttribute('data-dropping', '');
  });
  form.addEventListener('dragleave', function () {
    form.removeAttribute('data-dropping');
  });
  form.addEventListener('drop', function (event) {
    if (!holdsFiles(event)) return;
    event.preventDefault();
    form.removeAttribute('data-dropping');
    take(state, droppedOf(event.dataTransfer));
  });
}
