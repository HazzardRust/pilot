//! The chat panel (spec 2, 3, 4): the selected deck's chat, oldest first, in a viewport stuck to
//! its bottom, and a box whose Ctrl+Enter posts the draft as one `Action::Reply` to the chat thread,
//! the route every reply takes (`deck/view/chat.mjs` names the thread). The post goes through
//! `act::send`, so the frame never waits on the deck; `answered`, from the window's poll, empties the
//! draft once the deck has taken it, or keeps it and the deck's reason when it has not. The draft
//! lives here only, never on disk, and a live view never touches it.

use crate::theme::type_;
use rune::tok;
use rune::{Cx, El, GrowthSpec, ScrollSpec, TextEdit, Tracked, Tx, col, row, text, text_input};
use serde::Deserialize;

use super::media::{self, Chip, Descriptor, MediaCache, chips_of};
use super::notifications::open_from;
use super::queue::{since, this_minute};
use super::reply::{SEND_HINT, line_height, send_chord};
use super::thread::{self, Seen};
use super::underlined;
use crate::act::{self, Action};
use crate::app::State;
use crate::theme::{self, space};
use std::collections::{HashMap, HashSet};
use std::time::SystemTime;

/// The messages' viewport, in lines, at least, once there are any: it takes the room of a pane dragged taller.
const LINES: f32 = 12.0;
/// An unbuilt message's height until it is measured: its stamp and a line or two in their padding.
const ROW_ESTIMATE: f32 = 72.0;
/// The `act::send` key of the chat's one send.
const SEND: &str = "chat-send";

/// The chat's own view state: the half-typed draft, whether the reader is at the bottom, the text of
/// the send in flight, and the deck's word on the last refused send.
///
/// The draft is in the kept pane's key instead of `Tracked`: Rune borrows a drawn field's text for writing at
/// every view run, which would build the pane again each time.
#[derive(Debug, Default)]
pub struct Local {
    pub draft: TextEdit,
    /// Not drawn, so not `Tracked`.
    pub at_bottom: bool,
    pub refused: Tracked<Option<String>>,
    /// The files dropped on the box, each for the chat thread it was dropped on (deck-media S21).
    pub chips: Tracked<Vec<Chip>>,
    /// The note under the chips, by the chat thread it was raised on: a fifth file was not taken (E3).
    pub notes: Tracked<HashMap<String, Option<String>>>,
    /// The chat thread the send that is out goes to, its words and its chips.
    sending: Tracked<Option<(String, String, Vec<u64>)>>,
}

impl Local {
    /// A send is out and has not been answered.
    pub fn sending(&self) -> bool {
        self.sending.is_some()
    }
}

#[derive(Debug, Deserialize)]
struct Message<'a> {
    by: &'a str,
    at: Option<&'a str>,
    text: &'a str,
    #[serde(default)]
    seen: Option<Seen>,
    /// The message's files, each parsed alone, so one the window cannot read never stops the chat drawing.
    #[serde(default)]
    files: Vec<serde_json::Value>,
}

/// A thread Create opened, as `deck/view/chat.mjs` lists it.
#[derive(Debug, Deserialize)]
struct Thread {
    id: String,
    title: String,
}

#[derive(Debug, Default, Deserialize)]
struct Chat {
    id: Option<String>,
    #[serde(default)]
    threads: Vec<Thread>,
}

/// One link row per thread, each opening its thread as a notification's does.
fn thread_rows(threads: Vec<Thread>, dark: bool) -> impl Iterator<Item = El> {
    let t = tok::theme(dark);
    threads.into_iter().enumerate().map(move |(i, thread)| {
        let id = thread.id;
        // Level with the messages and the box under it, as the page's are.
        row()
            .w_full()
            .h(theme::size::row)
            .items_center()
            .key(format!("chat-thread-{i}"))
            .child(
                theme::control(underlined(&thread.title, t.text), dark)
                    .font(type_::BODY)
                    .role("link")
                    .truncate()
                    .grow(1.0)
                    .on_press(move |s: &mut State| open_from(s, "chat", &id)),
            )
    })
}

/// Ctrl+Enter in the box, or Send: the draft, trimmed, and the files dropped for thread `id` go to it once.
/// Nothing goes while one is out or a file is on its way up (E6), nor a blank draft with no file (E17).
/// Nor once the pane shows another deck's chat.
fn send(s: &mut State, id: &str) {
    if s.view
        .regions
        .get("chat")
        .is_none_or(|chat| chat["id"] != id)
    {
        return;
    }
    let c = &mut s.regions.chat;
    let said = c.draft.text.trim().to_string();
    let (chips, files): (Vec<u64>, Vec<String>) = media::taken(chips_of(&c.chips, id)).unzip();
    if (said.is_empty() && files.is_empty())
        || c.sending.is_some()
        || media::uploads(chips_of(&c.chips, id)).1 > 0
    {
        return;
    }
    *c.refused = None;
    *c.sending = Some((id.into(), c.draft.text.clone(), chips));
    let reply = Action::Reply {
        id: id.into(),
        text: said,
        choice: None,
        files,
    };
    act::send(&mut s.pending, SEND, reply);
}

/// The send's answer: a taken one empties the draft, unless the user has typed on since, and lets go the files it
/// carried; one dropped since waits for the next message. A refused or failed one keeps it all and says why.
pub fn answered(c: &mut Local, key: &str, refused: Option<String>) {
    if key != SEND {
        return;
    }
    let (id, said, files) = c.sending.take().unwrap_or_default();
    match refused {
        None => {
            if said == c.draft.text {
                c.draft.clear();
            }
            c.chips.retain(|chip| !files.contains(&chip.key));
            c.notes.remove(&id);
        }
        Some(reason) => *c.refused = Some(reason),
    }
}

/// Message `i` of the chat in the window's view, its age measured from `now`; blank once it is gone. A player
/// of a file `in_thread`, by id, is the open thread's to draw.
fn message_row(
    s: &State,
    i: usize,
    in_thread: &HashSet<String>,
    now: SystemTime,
    dark: bool,
) -> El {
    let message = s.view.regions.get("chat").map(|v| &v["messages"][i]);
    let Some(message) = message.and_then(|v| Message::deserialize(v).ok()) else {
        return col();
    };
    // The age, the whole stamp on hover, as the thread's byline.
    let by = match message.at {
        Some(at) => format!("{} · {}", message.by, since(Some(at), now)),
        None => message.by.to_string(),
    };
    let quiet = theme::tokens(dark).quiet;
    let mut stamp = theme::content(text(by).font(type_::CAPTION).color(quiet), dark);
    if let Some(at) = message.at {
        stamp = stamp.help(at);
    }
    // Every message as typed (QA-F2, L3), the user's and an agent's alike.
    // One selection with the list's, not one of its own, so it runs from message to message.
    let said = theme::markdown_as_typed(message.text, dark).selection_group(false);
    let mut one = col()
        .w_full()
        .gap(space::within)
        .padding(space::pad)
        .child(stamp)
        .child(said);
    // Its files under its words, as the thread draws them (deck-media S21).
    for file in &message.files {
        if let Ok(file) = Descriptor::deserialize(file) {
            let also = in_thread.contains(&file.id);
            one = one.child(media::chat_el(&file, &s.regions.media, also, dark));
        }
    }
    if let Some(seen) = &message.seen {
        one = one.child(thread::seen_line(seen, now, dark));
    }
    one
}

/// `thread` is the open thread's region: a player it draws, the chat does not. The rows read the media cache
/// from the window's state once they are built, so it is taken here to be a thing this pane reads.
pub fn draw(
    v: &serde_json::Value,
    local: &Local,
    _media: &MediaCache,
    thread: &serde_json::Value,
    cx: &mut Cx<State>,
) -> El {
    let dark = cx.system_dark();
    // No chat open: the tab's Create threads alone, or blank with none, as the HTML deck
    // (render-rail.mjs `if (!chat) return threads;`); a view that cannot be read draws the same,
    // never a dead window.
    let none =
        |threads: Vec<Thread>| thread_rows(threads, dark).fold(col(), |panel, el| panel.child(el));
    let Ok(chat) = Chat::deserialize(v) else {
        return none(Vec::new());
    };
    // Counted, not parsed: each row reads its own message once it is built.
    let said = match v.get("messages") {
        None => 0,
        Some(serde_json::Value::Array(messages)) => messages.len(),
        Some(_) => return none(Vec::new()),
    };
    let Some(id) = chat.id else {
        return none(chat.threads);
    };
    let (t, k) = (tok::theme(dark), theme::tokens(dark));

    let mut messages = col()
        .key("chat-messages")
        .w_full()
        .grow(1.0)
        .scroll(ScrollSpec { stick_bottom: true })
        .on_at_bottom(|s: &mut State, at| s.regions.chat.at_bottom = at);
    if said == 0 {
        messages = messages.child(theme::content(
            text("Nothing said here yet.")
                .font(type_::BODY)
                .color(k.quiet),
            dark,
        ));
    }
    // Only the messages near the viewport are built, however long the chat; a selection still runs through
    // the rest.
    let now = this_minute();
    let files = media::files_in(thread).into_iter();
    let in_thread: HashSet<String> = files.map(|file| file.id).collect();
    let list = col()
        .key("chat-list")
        .w_full()
        .gap(space::between)
        .selection_group(true)
        .growth(GrowthSpec::default())
        .virtual_rows(
            said,
            ROW_ESTIMATE,
            |_: &State, i| format!("chat-{i}").into(),
            move |s: &State, i| message_row(s, i, &in_thread, now, dark),
        )
        .virtual_rows_version(());
    let messages = messages.child(list);

    // The page's `<textarea rows="3">` and its Send button: three lines tall to start, growing past
    // them as the reply box does; Ctrl+Enter sends, Enter breaks the line, as in the reply box (S5).
    let (to, drop_at, paste_at) = (id.clone(), id.clone(), id.clone());
    let chips: Vec<&Chip> = chips_of(&local.chips, &id).collect();
    let note = local.notes.get(&id).and_then(|note| note.as_deref());
    let (taken, flying) = media::uploads(chips.iter().copied());
    // While a file is on its way up, Send says how far along it is and takes no press (E6), as Reply does.
    let label = if flying > 0 {
        format!("Uploading {} of {}…", taken + 1, taken + flying)
    } else {
        "Send".to_string()
    };
    let draft = text_input(&local.draft, type_::BODY)
        .key("chat-draft")
        .label("Message the pilot")
        .w_full()
        .placeholder("Say anything to the pilot.", k.quiet)
        .on_edit(|s: &mut State| &mut s.regions.chat.draft)
        .on_input_key(move |s: &mut State, ev: &rune::KeyEvent, tx: &mut Tx| {
            send_chord(s, ev, tx, |s| send(s, &id))
        })
        .on_input_paste(
            move |s: &mut State, content: &rune::ClipboardContent, _: &mut Tx| {
                media::paste(s, &paste_at, content, |r| {
                    let note = r.chat.notes.entry(paste_at.clone()).or_default();
                    (&mut r.chat.chips, note)
                })
            },
        )
        .on_submit(|s: &mut State, _: &mut Tx| s.regions.chat.draft.insert("\n"))
        .wrap_anywhere()
        .min_h(3.0 * line_height(type_::BODY) + 2.0 * space::pad)
        .padding(space::pad)
        .radius(theme::radius::button)
        .border(1.0, k.rule);
    let send_button = theme::control(
        row()
            .key("chat-send")
            .role("button")
            .label(label.as_str())
            .padding(space::pad)
            .border(1.0, k.rule)
            .child(text(label).font(type_::BODY).color(t.text)),
        dark,
    )
    .help(format!("Send ({SEND_HINT})"))
    .self_start()
    .disabled(local.sending() || flying > 0)
    // Always a Tab stop: without it Tab, Enter during an upload or a send would press the chip's Remove.
    // `send` refuses the press.
    .focusable(true)
    .on_press(move |s: &mut State| send(s, &to));
    // Files dropped anywhere on the chat attach to its next message.
    let mut panel = col().key("chat").gap(space::within).on_drop_files(
        move |s: &mut State, paths: &[std::path::PathBuf], _: &mut Tx| {
            media::drop_files(s, &drop_at, paths, |r| {
                let chat = &mut r.chat;
                let note = chat.notes.entry(drop_at.clone()).or_default();
                (&mut chat.chips, note)
            })
        },
    );
    for el in thread_rows(chat.threads, dark) {
        panel = panel.child(el);
    }
    // The least height is on a box around the list: a scrolling element's own counts for nothing in
    // the height of a pane sized by its contents.
    let messages = col()
        .w_full()
        .grow(1.0)
        .min_h(if said == 0 { 1.0 } else { LINES } * theme::size::row)
        .child(messages);
    panel = panel.child(messages).child(draft.color(t.text));
    let chips = (!chips.is_empty()).then(|| media::chips_el(chips, note, dark));
    panel = panel.child(media::chips_over(chips, send_button));
    if let Some(reason) = &*local.refused {
        panel = panel.child(theme::content(
            text(reason)
                .font(type_::CAPTION)
                .color(k.state.unacknowledged),
            dark,
        ));
    }
    panel.grow(1.0)
}
