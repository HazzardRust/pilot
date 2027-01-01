//! One file per region (L5): each parses its part of the view, draws it, and owns a `Local` for
//! its own view state, so a region slice edits its own file and nothing of `app.rs`.

pub mod agents;
pub mod archive;
pub mod archive_detail;
pub mod chat;
pub mod edge_tab;
pub mod graph;
pub mod handoff_rate;
pub mod history;
pub mod media;
pub mod notifications;
pub mod queue;
pub mod reply;
pub mod reports;
pub mod run_card;
pub mod status;
pub mod strip;
pub mod tabs;
pub mod thread;
pub mod tickets;
pub mod usage;
pub mod viewer;

use std::collections::HashSet;
use std::f32::consts::FRAC_PI_2;

use rune::{Color, El, Span, Tracked, icon, rich, row};
use rune_kit::glyphs;

use crate::app::State;
use crate::theme::{self, space, type_};

/// Every region's own view state, one field each. What a kept side pane reads is `Tracked`: borrowing it
/// for writing builds that pane again (rune-memory §2.3).
#[derive(Debug, Default)]
pub struct Locals {
    pub agents: Tracked<agents::Local>,
    pub archive: archive::Local,
    /// `Tracked` field by field.
    pub chat: chat::Local,
    pub graph: Tracked<graph::Local>,
    pub history: history::Local,
    /// The pictures drawn under messages, by media id, kept across view refetches (deck-media A10).
    pub media: Tracked<media::MediaCache>,
    pub notifications: Tracked<notifications::Local>,
    pub queue: queue::Local,
    pub reply: reply::Local,
    /// The boxes of the threads not open (spec 14).
    pub drafts: reply::Drafts,
    pub reports: reports::Local,
    pub status: Tracked<status::Local>,
    pub strip: strip::Local,
    pub tabs: tabs::Local,
    pub tickets: Tracked<tickets::Local>,
    pub usage: usage::Local,
}

/// `words` underlined, as the page draws every link and every press with no box.
fn underlined(words: &str, ink: Color) -> El {
    rich(words, vec![Span::new(0, words.len()).underline(ink)]).color(ink)
}

/// The Overview's sections a panel has open, by their decks' names. Each is shut on arrival, as the page serves it.
type Sections = HashSet<String>;

/// A deck's name over its rows on the Overview (deck.css `.run-section > summary`), which opens and shuts them.
fn section(
    key: String,
    name: &str,
    shown: &Sections,
    of: fn(&mut Locals) -> &mut Sections,
    dark: bool,
) -> El {
    let t = theme::tokens(dark);
    let open = shown.contains(name);
    let ink = if open { t.text } else { t.quiet };
    let to = name.to_string();
    theme::control(row(), dark)
        .role("button")
        .label(name)
        .expanded(open)
        .w_full()
        .min_h(theme::size::row)
        .gap(space::s2)
        .center_y()
        .child(
            icon(&glyphs::CHEVRON_DOWN, space::s4)
                .key(format!("{key}-arrow"))
                .rotate(if open { 0.0 } else { -FRAC_PI_2 })
                .color(ink),
        )
        .child(
            theme::capitals(name, type_::BODY)
                .color(ink)
                .shrink()
                .min_w(0.0)
                .wrap(),
        )
        .key(key)
        .on_press(move |s: &mut State| {
            let shown = of(&mut s.regions);
            if !shown.remove(&to) {
                shown.insert(to.clone());
            }
        })
}
