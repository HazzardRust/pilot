//! Settled threads by day and the items screen, as `deck/view/history.mjs` grouped them: the days and
//! their order are the view's (L2); this file folds them and draws S7's cards, one section each.

use std::collections::{BTreeMap, BTreeSet};
use std::time::SystemTime;

use crate::theme::type_;
use rune::tok;
use rune::{Cx, El, Span, TextCase, col, rich, row, text};
use serde::Deserialize;

use super::queue::{self, Card};
use crate::act::{self, Action};
use crate::app::State;
use crate::regions::reply::Drafts;
use crate::theme::{self, space};

/// The `act::send` key a run's dismiss goes under, before the run's id.
const DISMISS: &str = "dismiss-run-";

/// This window's folds (day key to open, over the view's own `open`), the run whose dismiss is
/// asking, those whose dismiss is sent, and the deck's refusals of them (run id to reason).
#[derive(Debug, Default)]
pub struct Local {
    pub folded: BTreeMap<String, bool>,
    pub confirming: Option<String>,
    pub dismissed: BTreeSet<String>,
    pub refused: BTreeMap<String, String>,
}

/// A run's answered dismiss: the press is back, for the run comes back the moment it posts again, and a refusal's
/// words stand under the row.
pub fn answered(h: &mut Local, key: &str, refused: Option<String>) {
    if let Some(id) = key.strip_prefix(DISMISS) {
        h.dismissed.remove(id);
        if let Some(reason) = refused {
            h.refused.insert(id.into(), reason);
        }
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Day {
    key: String,
    heading: String,
    open: bool,
    cards: Vec<Card>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct RunRow {
    id: String,
    name: String,
    repo: String,
    started_at: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct History {
    days: Vec<Day>,
    runs: Vec<RunRow>,
    /// The page's words over the runs and in each one's dismiss; sent with the runs.
    words: Words,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Words {
    count: String,
    dismiss: String,
    help: String,
    ask: String,
}

/// A run's confirmed dismiss sends once, shown sent at once; its answer comes back through `answered`.
pub fn dismiss(s: &mut State, id: &str) {
    let h = &mut s.regions.history;
    h.confirming = None;
    if !h.dismissed.insert(id.into()) {
        return;
    }
    h.refused.remove(id);
    let run = Action::DismissRun { id: id.into() };
    act::send(&mut s.pending, &format!("{DISMISS}{id}"), run);
}

fn run_row(r: &RunRow, words: &Words, local: &Local, dark: bool) -> El {
    let t = theme::tokens(dark);
    let key = |part: &str| format!("run-{}-{part}", r.id);
    let sent = local.dismissed.contains(&r.id);
    let mut line = row().key(key("row")).gap(space::s4).flex_wrap().center_y();
    // The page's order: the question stands where its row was, then the run it is about.
    if local.confirming.as_deref() == Some(r.id.as_str()) {
        let id = r.id.clone();
        let yes = queue::button(key("yes"), "Confirm", t.text, dark).on_press_tx(
            move |s: &mut State, tx: &mut rune::Tx| {
                tx.instant();
                dismiss(s, &id);
            },
        );
        line = line.child(queue::confirm(
            &key("confirm"),
            &words.ask,
            yes,
            dark,
            |s| s.regions.history.confirming = None,
        ));
    }
    let said = format!(
        "{} · started {}",
        r.name,
        queue::ago(&r.started_at, SystemTime::now())
    );
    let spans = vec![Span::new(0, r.name.len()).bold()];
    line = line.child(theme::content(
        rich(said, spans)
            .key(key("name"))
            .font(type_::BODY)
            .color(t.text)
            .help(r.repo.as_str()),
        dark,
    ));
    if local.confirming.as_deref() != Some(r.id.as_str()) {
        let id = r.id.clone();
        let ink = if sent { t.quiet } else { t.text };
        let mut button = queue::button(key("dismiss"), &words.dismiss, ink, dark)
            .help(words.help.as_str())
            .disabled(sent);
        if !sent {
            button = button.on_press_tx(move |s: &mut State, tx: &mut rune::Tx| {
                tx.instant();
                s.regions.history.confirming = Some(id.clone());
            });
        }
        line = line.child(button);
    }
    let out = col().w_full().gap(space::s2).child(line);
    match local.refused.get(&r.id) {
        Some(reason) => out.child(theme::content(
            text(reason)
                .key(key("refused"))
                .font(type_::BODY)
                .color(t.state.unacknowledged)
                .wrap(),
            dark,
        )),
        None => out,
    }
}

fn day(d: &Day, local: &Local, q: &queue::Local, drafts: &Drafts, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let (t, ui) = (theme::tokens(dark), tok::theme(dark));
    let open = local.folded.get(&d.key).copied().unwrap_or(d.open);
    let key = d.key.clone();
    let heading = row()
        .w_full()
        .gap(space::pad)
        .child(
            theme::control(text(&d.heading), dark)
                .key(format!("day-{}", d.key))
                .role("button")
                .font(type_::CAPTION)
                .color(ui.text)
                .on_press(move |s: &mut State| {
                    s.regions.history.folded.insert(key.clone(), !open);
                }),
        )
        .child(theme::content(
            text(d.cards.len().to_string())
                .font(type_::CAPTION)
                .color(t.quiet),
            dark,
        ));
    let mut section = col().w_full().gap(space::pad).child(heading);
    if open {
        // No gap: each stripe runs from hairline to hairline, as in the queue.
        let cards = d.cards.iter().fold(col().w_full(), |cards, c| {
            cards
                .child(queue::card(&c.in_window(q, drafts), cx))
                .child(theme::separator(dark))
        });
        section = section.child(cards);
    }
    section
}

/// `q` and `drafts` are the queue's: a card asks, sends and warns here as it does on the home page.
pub fn draw(
    v: &serde_json::Value,
    local: &Local,
    q: &queue::Local,
    drafts: &Drafts,
    cx: &mut Cx<State>,
) -> El {
    // A region the view cannot be read as draws empty rather than taking the window down.
    let history = History::deserialize(v).unwrap_or_default();
    let mut region = col().key("history").w_full().gap(space::between);
    if history.runs.is_empty() && history.days.is_empty() {
        return region.child(theme::empty(
            "No finished threads yet.",
            "history-none",
            cx.system_dark(),
        ));
    }
    if !history.runs.is_empty() {
        let dark = cx.system_dark();
        let count = text(&history.words.count)
            .font(type_::spaced(type_::BODY))
            .text_case(TextCase::Uppercase)
            .color(theme::tokens(dark).quiet);
        let head = col()
            .w_full()
            .gap(space::s3)
            .child(theme::content(count, dark));
        let runs = history.runs.iter().fold(head, |runs, r| {
            runs.child(run_row(r, &history.words, local, dark))
        });
        region = region.child(runs);
    }
    for d in &history.days {
        region = region.child(day(d, local, q, drafts, cx));
    }
    region
}
