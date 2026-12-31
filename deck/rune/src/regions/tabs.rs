//! The header's tab strip: Overview, then one tab per deck, each its name, its ended and unacknowledged
//! marks and its open count as the view resolved them (`deck/view/tabs.mjs`), the chosen one underlined. A press
//! asks the deck for that tab's view. The last tab, `+`, opens a box for a directory path whose Add
//! posts it as typed, trimmed, to `/add-deck`: the daemon alone checks it (deck-polish L4), and its
//! refusal is drawn beside the box, which keeps the path.

use crate::theme::type_;
use rune::{Cx, El, TextEdit, row, text, text_input};
use serde::Deserialize;

use crate::act::{self, Acted, Pending};
use crate::act_deck::DeckAction;
use crate::app::{State, go};
use crate::client::{Query, Result};
use crate::theme::{self, space};

/// The page's gap between two tabs, 1.25 rem, and its path box, 24 rem.
const BETWEEN: f32 = 20.0;
const PATH: f32 = 384.0;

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
    name: String,
    /// The deck a press asks for; none on the overview.
    #[serde(default)]
    repo: Option<String>,
    count: u64,
    #[serde(default)]
    ended: bool,
    #[serde(default)]
    unacknowledged: bool,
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
    let k = theme::tokens(dark);
    // The page's `<nav>` of links, and buttons in it: rune's `tab` role takes no pointer press.
    // deck.css's `.runs-strip`: a line of words in capitals, quiet but for the chosen tab, which is
    // underlined; a line too short for the next tab whole wraps it onto the next one.
    let strip = row()
        .key("tabs")
        .w_full()
        .role("navigation")
        .items_end()
        .flex_wrap()
        .gaps(space::s0, BETWEEN);
    let strip = tabs.into_iter().enumerate().fold(strip, |strip, (i, tab)| {
        let ink = if tab.selected { k.text } else { k.quiet };
        // A tab too long for a whole line is cut in its name, so its marks and its count stay.
        let name = theme::capitals(&tab.name, type_::BODY)
            .key(format!("tab-{i}-name"))
            .color(ink)
            .truncate()
            .min_w(space::s0);
        let mut one = theme::control(row(), dark)
            .key(format!("tab-{i}"))
            .role("button")
            .shrink()
            .min_w(space::s0)
            .gap(space::s3)
            .child(name);
        // `.ended` keeps its case: a word about the deck, not a second name for it, a quiet step under its ink.
        if tab.ended {
            let ink = ink.alpha(ink.a * k.quiet.a);
            one = one.child(text("ended").font(type_::BODY).color(ink));
        }
        if tab.unacknowledged {
            let said = text("unacknowledged").font(type_::BODY);
            one = one.child(said.color(k.state.unacknowledged));
        }
        // The page's `inset 0 -1px`: a line on the tab's own foot, which moves nothing.
        let edge = Some(space::s0);
        let line = tab.selected.then(|| {
            theme::separator(dark)
                .key(format!("tab-{i}-line"))
                .pin(edge, None, edge, edge)
                .fill(ink)
        });
        let run = tab.repo;
        strip.child(
            one.child(theme::capitals(&tab.count.to_string(), type_::BODY).color(ink))
                .children(line)
                .on_press(move |s: &mut State| select(s, run.clone())),
        )
    });
    let open = local.adding.is_some();
    let plus = theme::control(row(), dark)
        .key("tab-add")
        .role("button")
        .label("Add a deck by path")
        .expanded(open)
        .on_press(|s: &mut State| {
            let local = &mut s.regions.tabs;
            local.adding = match local.adding.take() {
                Some(_) => None,
                None => Some(TextEdit::default()),
            };
            local.refused = None;
        })
        .child(
            text("+")
                .font(type_::BODY)
                .color(if open { k.text } else { k.quiet }),
        );
    let strip = strip.child(plus);
    let Some(edit) = &local.adding else {
        return strip;
    };
    let path = text_input(edit, type_::BODY)
        .key("add-deck-path")
        .label("Directory path")
        .w(PATH)
        .placeholder("Absolute path of a directory", k.quiet)
        .on_edit(|s: &mut State| s.regions.tabs.adding.get_or_insert_with(TextEdit::default))
        .on_submit(|s: &mut State, _| add(s))
        .color(k.text)
        .px(space::s2)
        .border(1.0, k.rule);
    let mut add_button = theme::control(row(), dark)
        .key(ADD)
        .role("button")
        .px(space::s4)
        .border(1.0, k.rule)
        .child(text("Add").font(type_::BODY).color(k.text));
    add_button = if pending.is_sent(ADD) {
        add_button.disabled(true)
    } else {
        add_button.on_press(add)
    };
    // On the tabs' own line after `+`, as the page opens it, with a refusal's reason after them.
    let refused = local.refused.as_ref().map(|reason| {
        let said = text(reason).key("add-deck-refused").role("alert");
        let said = said.font(type_::BODY).color(k.state.waiting).wrap();
        theme::content(said, dark)
    });
    strip
        .child(
            row()
                .key("add-deck")
                .gap(space::within)
                .child(path)
                .child(add_button),
        )
        .children(refused)
}
