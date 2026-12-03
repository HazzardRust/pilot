//! The header's tab strip: Overview, then one tab per deck, each its code, name, open count and
//! ended mark as the view resolved them (`deck/view/tabs.mjs`), the chosen one in full ink. A press
//! asks the deck for that tab's view. The last tab, `+`, opens a box for a directory path whose Add
//! posts it as typed, trimmed, to `/add-deck`: the daemon alone checks it (deck-polish L4), and its
//! refusal is drawn beside the box, which keeps the path. At the row's right end, ⋯ opens the menu
//! (`strip::draw`). Spacing is `theme::space`.

use crate::theme::type_;
use rune::tok;
use rune::{Cx, El, TextEdit, col, row, text, text_input};
use serde::Deserialize;

use crate::act::{self, Acted, Pending};
use crate::act_deck::DeckAction;
use crate::app::{State, go};
use crate::client::{Query, Result};
use crate::regions::strip::menu;
use crate::theme::{self, space};

/// A tab name of this many characters or fewer is never cut by a crowded strip.
const KEPT_CH: usize = 8;
/// A glyph's advance as a share of the mono face's size, rounded up so a kept name is never short.
const KEPT_ADVANCE: f32 = 0.7;

/// The `act::send` key of the add-deck box's Add, which is also its button's.
const ADD: &str = "add-deck-add";

/// The add-deck box: the path being typed while it is open, and the deck's word on the last refusal.
#[derive(Debug, Default)]
pub struct Local {
    pub adding: Option<TextEdit>,
    pub refused: Option<String>,
}

impl Local {
    /// The deck's answer to an add. `/add-deck` answers a refusal as a 303 carrying `refused`, as a
    /// navigation lands; either way the box keeps the path beside the reason. Taken closes the box
    /// and answers the deck it landed on.
    pub fn acted(&mut self, acted: Acted) -> Option<String> {
        let reason = match &acted {
            Acted::Refused { reason } => reason.clone(),
            Acted::Taken { .. } => match acted.param("refused") {
                Some(reason) => reason,
                None => {
                    self.adding = None;
                    self.refused = None;
                    return acted.param("run");
                }
            },
        };
        // A refusal with no words is still a refusal, never a blank line.
        self.refused = Some(if reason.trim().is_empty() {
            "the deck refused that path".into()
        } else {
            reason
        });
        None
    }
}

#[derive(Debug, Deserialize)]
struct Tab {
    code: String,
    name: String,
    /// The deck a press asks for; none on the overview.
    #[serde(default)]
    repo: Option<String>,
    count: u64,
    #[serde(default)]
    ended: bool,
    #[serde(default)]
    selected: bool,
}

#[derive(Debug, Default, Deserialize)]
struct Tabs {
    #[serde(default)]
    tabs: Vec<Tab>,
}

/// Chooses a deck, `None` the overview: the window's query names it alone and the live reader is
/// asked for its view off the UI thread, as an opened thread is (`notifications::open_thread`).
/// The overview is an empty `run`, as the page's `/?run=` is: with no `run` the deck lands on its
/// one live tab.
pub fn select(s: &mut State, run: Option<String>) {
    let query = Query {
        run: Some(run.unwrap_or_default()),
        all: s.query.all,
        ..Query::default()
    };
    go(s, query);
}

/// Add: the typed path, trimmed and nothing else, posted through `act::send`; a blank box posts
/// nothing, as the page's required field does. The answer comes back through `answered`.
pub fn add(s: &mut State) {
    let path = s
        .regions
        .tabs
        .adding
        .as_ref()
        .map(|edit| edit.text.trim().to_string())
        .filter(|path| !path.is_empty());
    if let Some(path) = path {
        act::send(&mut s.pending, ADD, DeckAction::AddDeck { path });
    }
}

/// The deck's answer to an add: a deck taken is selected, as the page lands on it.
pub fn answered(s: &mut State, key: &str, acted: &Result<Acted>) {
    if key != ADD {
        return;
    }
    let local = &mut s.regions.tabs;
    let landed = match acted {
        Ok(acted) => local.acted(acted.clone()),
        Err(err) => {
            local.refused = Some(err.to_string());
            None
        }
    };
    if let Some(run) = landed {
        select(s, Some(run));
    }
}

pub fn draw(v: &serde_json::Value, local: &Local, pending: &Pending, cx: &mut Cx<State>) -> El {
    // A region the view cannot be read as draws empty rather than taking the window down.
    let tabs = Tabs::deserialize(v).unwrap_or_default().tabs;
    let dark = cx.system_dark();
    let (t, k) = (tok::theme(dark), theme::tokens(dark));
    // The page's `<nav>` of links, and buttons in it: rune's `tab` role takes no pointer press.
    // deck.css's `.runs-strip a`: a line of words, uppercase, in the body size of the mono family,
    // quiet but for the chosen tab, its count in the tab's own ink (the user's target, 2026-11-21).
    let face = type_::BODY.mono();
    // VS Code's tabs (rune-polish S8): the strip is a band of its own colour, the chosen tab is the
    // page itself risen from it with rounded top corners, and the rest take no fill of their own.
    let band = theme::roles(dark).tab_band;
    // A strip too narrow for every tab at its least (code, kept name, count) wraps onto a next line
    // rather than run a name over its neighbour (QA at 800 px, 2026-11-30). A tab moves down only
    // whole, so a tab alone on a line too short for it is the one that cuts its name.
    let strip = row()
        .key("tabs")
        // It grows into the row's room, which pushes ⋯ to the right end; it shrinks first, so ⋯
        // stays whole beside many decks.
        .grow(1.0)
        .min_w(space::s0)
        .role("navigation")
        .items_end()
        .flex_wrap()
        .fill(band)
        .pt(space::s2)
        .px(space::s2)
        // Tabs abut, as VS Code's do, and a wrapped line sits straight under the one above.
        .gap(space::s0);
    let strip = tabs.into_iter().enumerate().fold(strip, |strip, (i, tab)| {
        let ink = if tab.selected {
            t.text
        } else {
            t.text_secondary
        };
        let mut one = theme::control(row(), dark)
            .key(format!("tab-{i}"))
            .role("button")
            .items_center()
            .gap(space::within)
            .px(space::s4)
            .py(space::s3)
            .child(text(tab.code.to_uppercase()).font(face).color(ink));
        if tab.name != tab.code {
            // The strip shrinks a tab by its share; a short name keeps its room, a long one gives up
            // the rest of its width as "…" (DESIGN.md §3 "One line, cut with an ellipsis").
            let kept = tab.name.chars().count().min(KEPT_CH) as f32 * face.size * KEPT_ADVANCE;
            // A tab with no name to cut (the overview) keeps its whole width.
            one = one.shrink().child(
                text(tab.name.to_uppercase())
                    .key(format!("tab-{i}-name"))
                    .truncate()
                    .min_w(kept)
                    .font(face)
                    .color(ink),
            );
        }
        // `.ended` keeps its case: a word about the deck, not a second name for it.
        if tab.ended {
            one = one.child(text("ended").font(face).color(t.text_secondary));
        }
        if tab.selected {
            // The chosen tab is the page under the strip, open at its foot, not underlined.
            let r = theme::radius::button;
            one = one.fill(t.bg).corners([r, r, 0.0, 0.0]);
        }
        let run = tab.repo;
        strip.child(
            one.child(text(tab.count.to_string()).font(face).color(ink))
                .on_press(move |s: &mut State| select(s, run.clone())),
        )
    });
    let plus = theme::control(row(), dark)
        .key("tab-add")
        .role("button")
        .label("Add a deck by path")
        .px(space::s4)
        .py(space::s3)
        .on_press(|s: &mut State| {
            let local = &mut s.regions.tabs;
            local.adding = match local.adding.take() {
                Some(_) => None,
                None => Some(TextEdit::default()),
            };
            local.refused = None;
        })
        .child(text("+").font(face).color(t.text_secondary));
    // The ⋯ menu's toggle (rune-polish S7, A3): at the row's right end, its popover `strip::draw`.
    let more = theme::control(row(), dark)
        .key("menu-toggle")
        .role("button")
        .label("More")
        // A glyph this small needs room round it to be a fair target and to show its ring.
        .px(space::within)
        // On the first line of tabs, level with their words.
        .mt(space::s2)
        .py(space::s3)
        .on_press(menu)
        .child(text("⋯").font(face).color(t.text_secondary));
    // The band's foot is the header's: no gap and no rule under it, so the chosen tab runs on into the
    // body as VS Code's does (spec 9, QA-L2).
    let header = col().key("tabs-header").child(
        // The band runs on under ⋯ to the header's end, as VS Code's runs past its last tab.
        row()
            .w_full()
            .items_start()
            .fill(band)
            .pr(space::s2)
            .gap(space::between)
            .child(strip.child(plus))
            .child(more),
    );
    let Some(edit) = &local.adding else {
        return header;
    };
    let path = text_input(edit, type_::BODY)
        .key("add-deck-path")
        .label("Directory path")
        .grow(1.0)
        .placeholder("Absolute path of a directory", k.quiet)
        .on_edit(|s: &mut State| s.regions.tabs.adding.get_or_insert_with(TextEdit::default))
        .on_submit(|s: &mut State, _| add(s));
    let mut add_button = theme::control(row(), dark)
        .key(ADD)
        .role("button")
        .child(text("Add").font(type_::BODY).color(t.text));
    add_button = if pending.is_sent(ADD) {
        add_button.disabled(true)
    } else {
        add_button.on_press(add)
    };
    let add_box = row()
        .key("add-deck")
        .gap(space::within)
        .child(path.color(t.text))
        .child(add_button);
    // The add box sits under the band, 12 px clear of it and of what it adds (deck.css's `header`
    // padding), with the header's hairline under it.
    let mut adding = col().gap(space::s4).pt(space::s4).child(add_box);
    if let Some(reason) = &local.refused {
        adding = adding.child(theme::content(
            text(reason)
                .key("add-deck-refused")
                .role("alert")
                .font(type_::CAPTION)
                .color(k.state.unacknowledged),
            dark,
        ));
    }
    header.child(adding.child(theme::separator(dark)))
}
