//! The viewer (deck-media S17, spec 16, 17): one picture or video in front of the window, everything behind it
//! dimmed. It draws the thread's own `Player` or `Image` from `MediaCache`, so opening and closing it fetches
//! and restarts nothing; Escape, a press on the dimmed window and Close each shut it.

use rune::{Color, Cx, El, Transition, col, el, row};

use crate::app::State;
use crate::client::Descriptor;
use crate::regions::media;
use crate::theme::{self, size, space};

/// How dark the window behind goes, as the web page's viewer dims it.
const DIM: f32 = 0.7;

/// Puts `file` in front.
pub fn open(s: &mut State, file: &Descriptor) {
    s.regions.media.front = Some(file.id.clone());
    s.regions.viewer = Some(file.clone());
}

/// Takes the file in front away; a clip plays on in the thread.
pub fn close(s: &mut State) {
    s.regions.media.front = None;
    s.regions.viewer = None;
}

/// The dimmed window and the file on a card over it, or none while closed.
pub fn draw(s: &State, cx: &mut Cx<State>) -> Option<El> {
    let file = s.regions.viewer.as_ref()?;
    let dark = cx.system_dark();
    // The window is the title bar and the content under it (`layout::strips`).
    let [w, h] = cx.layout_size("content").unwrap_or_default();
    // Clear around the card, and inside it the head and the controls, `s8` each with its gap.
    let around = 2.0 * (space::s7 + space::pad);
    let room = [
        (w - around).max(space::s8),
        (h + size::titlebar - around - 2.0 * space::s8).max(space::s8),
    ];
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
    let trigger = if file.kind.starts_with("image/") {
        "open"
    } else {
        "bigger"
    };
    let card = col()
        .key("viewer-card")
        .label(file.name.as_str())
        .padding(space::pad)
        .gap(space::within)
        .items_center()
        .fill(rune::tok::theme(dark).bg)
        .radius(theme::radius::button)
        .child(head)
        .child(media::front_el(file, &s.regions.media, room, dark))
        .modal(true, close)
        .focus_return(format!("media-{}-{trigger}", file.id));
    Some(
        el().key("viewer")
            .absolute(space::s0, space::s0)
            .w_full()
            .h_full()
            .center()
            .fill(Color::BLACK.alpha(DIM))
            // At once: a fade out would draw the player here and in the thread together.
            .transition(Transition::none())
            .child(card),
    )
}
