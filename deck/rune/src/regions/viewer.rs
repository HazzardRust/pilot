//! The viewer (deck-media S17, spec 16, 17): one picture or video in front of the window, everything behind it
//! dimmed. It draws the thread's own `Player` or `Image` from `MediaCache`, so opening and closing it fetches
//! and restarts nothing; Escape, a press on the dimmed window and Close each shut it. A video can fill the screen
//! from here or from the thread; Escape leaves that first. An arrow at each side, and Left and Right, step through the
//! pictures and videos of the thread or chat it was opened from (walkthrough-pictures spec 7-10).

use rune::{Color, Cx, El, Key, KeyEvent, Mods, Transition, Tx, col, el, row};

use crate::app::State;
use crate::client::Descriptor;
use crate::regions::media::{self, Behind};
use crate::theme::{self, size, space};

/// How dark the window behind goes, as the web page's viewer dims it.
const DIM: f32 = 0.7;

/// Puts `file` in front; closing it gives focus back to `opener`, the key of the control pressed.
pub fn open(s: &mut State, file: &Descriptor, opener: &str) {
    s.regions.media.front = Some(file.clone());
    s.regions.media.opener = opener.to_string();
}

/// Takes the file in front away; a clip plays on in the thread.
pub fn close(s: &mut State) {
    s.regions.media.front = None;
}

/// Fills the screen with clip `id`, or goes back to where it was: the thread, or the viewer. The player is the same
/// one throughout, so it keeps its place.
pub fn full_screen(s: &mut State, tx: &mut Tx, id: &str) {
    let media = &mut s.regions.media;
    match media.full.take() {
        Some(Behind::Thread) => media.front = None,
        Some(Behind::Viewer) => {}
        None if media.front.as_ref().is_some_and(|file| file.id == id) => {
            media.full = Some(Behind::Viewer);
        }
        None => {
            let Some(file) = media::files(&s.view).into_iter().find(|file| file.id == id) else {
                return;
            };
            media.front = Some(file);
            media.full = Some(Behind::Thread);
        }
    }
    tx.toggle_full_screen();
}

/// Leaves full screen once nothing is in front: an answer of the deck's can change the screen while a clip fills it,
/// and `close` has no window to give back.
pub fn settle(s: &mut State, tx: &mut Tx) {
    let media = &s.regions.media;
    if media.full.is_some() && media.front.is_none() {
        s.regions.media.full = None;
        tx.toggle_full_screen();
    }
}

/// Escape, and a press beside the card: full screen goes first, then the viewer.
fn dismiss(s: &mut State, tx: &mut Tx) {
    let media = &s.regions.media;
    match (&media.full, &media.front) {
        (Some(_), Some(file)) => {
            let id = file.id.clone();
            full_screen(s, tx, &id);
        }
        _ => close(s),
    }
}

/// The picture or video `by` places after the one in front, in the thread or chat it was opened from.
fn neighbour(s: &State, by: i32) -> Option<Descriptor> {
    let front = s.regions.media.front.as_ref()?;
    let mut all = media::shown_in(s, &front.id);
    let at = all.iter().position(|file| file.id == front.id)?;
    let to = at.checked_add_signed(by as isize)?;
    (to < all.len()).then(|| all.swap_remove(to))
}

/// Puts the previous (-1) or next (1) picture or video in front; nothing past an end. A clip left is paused at its
/// place, and one reached waits for its Play.
pub fn step(s: &mut State, by: i32) {
    if let Some(to) = neighbour(s, by) {
        media::swap_front(s, to);
    }
}

/// `step`, and the keyboard to what the web page's viewer focuses: a video, by its Play, so Space plays it; on a
/// picture the arrow for `by`, or at an end the other one.
fn walk(s: &mut State, tx: &mut Tx, by: i32) {
    if neighbour(s, by).is_none() {
        return;
    }
    step(s, by);
    let Some(file) = &s.regions.media.front else {
        return;
    };
    let on = if file.kind.starts_with("video/") {
        format!("viewer-{}-play", file.id)
    } else {
        let to = if neighbour(s, by).is_some() { by } else { -by };
        arrow_key(to).to_string()
    };
    tx.focus(on, tx.by_keys());
}

/// The viewer's keys, before the control in it that has the focus: Left and Right step, also on a video, whose Page
/// Up and Page Down move a minute. A clip filling the screen from the thread was not opened here, and keeps its own.
pub fn key(s: &mut State, ev: &KeyEvent, tx: &mut Tx) -> bool {
    let media = &s.regions.media;
    if ev.mods != Mods::default() || media.full == Some(Behind::Thread) {
        return false;
    }
    let Some(id) = media.front.as_ref().map(|file| file.id.clone()) else {
        return false;
    };
    let by = match ev.key {
        Key::Left => -1,
        Key::Right => 1,
        Key::PageUp | Key::PageDown => {
            if let Some(player) = media.player(&id) {
                media::step_seek(player, if ev.key == Key::PageUp { 10 } else { -10 });
            }
            return true;
        }
        _ => return false,
    };
    if media.full.is_some() && neighbour(s, by).is_some() {
        full_screen(s, tx, &id);
    }
    walk(s, tx, by);
    true
}

fn arrow_key(by: i32) -> &'static str {
    if by < 0 {
        "viewer-previous"
    } else {
        "viewer-next"
    }
}

/// The arrow for `by` beside the file, or its room alone with nowhere to go.
fn arrow(s: &State, by: i32, dark: bool) -> El {
    let (sign, name) = if by < 0 {
        ("←", "Previous picture or video")
    } else {
        ("→", "Next picture or video")
    };
    let button = neighbour(s, by).map(|_| {
        media::player_button(arrow_key(by).into(), sign, dark)
            .label(name)
            .w_full()
            .justify_center()
            .on_press_tx(move |s: &mut State, tx| walk(s, tx, by))
    });
    el().w(space::s8).children(button)
}

/// The dimmed window and the file on a card over it, or none while closed.
pub fn draw(s: &State, cx: &mut Cx<State>) -> Option<El> {
    let file = s.regions.media.front.as_ref()?;
    let dark = cx.system_dark();
    // The window is the title bar and the content under it (`layout::strips`).
    let [w, h] = cx.layout_size("content").unwrap_or_default();
    // Clear around the card, and inside it the head, `s8` with its gap.
    let around = 2.0 * (space::s7 + space::pad);
    let room = [
        // Less an arrow and its gap at each side.
        (w - around - 2.0 * (space::s8 + space::pad)).max(space::s8),
        (h + size::titlebar - around - space::s8).max(space::s8),
    ];
    let front = media::front_el(file, &s.regions.media, room, dark);
    let over = el()
        .key("viewer")
        .absolute(space::s0, space::s0)
        .w_full()
        .h_full()
        // At once: a fade out would draw the player here and in the thread together.
        .transition(Transition::none());
    if s.regions.media.full.is_some() {
        let card = col()
            .key("viewer-card")
            .label(file.name.as_str())
            .w_full()
            .h_full()
            .child(front)
            .on_key(key)
            .modal_tx(false, dismiss)
            .focus_return(s.regions.media.opener.as_str());
        return Some(over.fill(Color::BLACK).child(card));
    }
    let head = row()
        .w_full()
        .gap(space::pad)
        .items_center()
        .child(
            media::caption(file, &s.regions.media, &format!("viewer-{}", file.id), dark)
                .grow(1.0)
                .min_w(space::s0),
        )
        .child(media::player_button("viewer-close".into(), "Close", dark).on_press(close));
    let card = col()
        .key("viewer-card")
        .label(file.name.as_str())
        .padding(space::pad)
        .gap(space::within)
        .items_center()
        .fill(rune::tok::theme(dark).bg)
        .radius(theme::radius::button)
        .child(head)
        .child(
            row()
                .gap(space::pad)
                .items_start()
                .child(arrow(s, -1, dark))
                .child(front)
                .child(arrow(s, 1, dark)),
        )
        .on_key(key)
        .modal_tx(true, dismiss)
        .focus_return(s.regions.media.opener.as_str());
    Some(over.center().fill(Color::BLACK.alpha(DIM)).child(card))
}
