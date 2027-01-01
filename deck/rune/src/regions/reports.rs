//! The Reports panel as `deck/view/reports.mjs` resolved it: the repository's closing reports, each with a ×
//! that hides it. What was hidden is the window's own prefs (A4), kept by id so it stays hidden across a restart.

use crate::theme::type_;
use rune::tok;
use rune::{Cx, El, col, el, row, text};
use serde::Deserialize;

use super::notifications::{OFF, keep, names, open_from};
use super::underlined;
use crate::app::State;
use crate::prefs::Prefs;
use crate::theme::{self, size, space};

#[derive(Debug, Default)]
pub struct Local;

#[derive(Debug, Deserialize)]
struct Report {
    id: String,
    title: String,
    /// Not yet closed by the pilot: the page's "open" mark, in the waiting colour.
    #[serde(default)]
    open: bool,
}

#[derive(Debug, Default, Deserialize)]
struct Reports {
    #[serde(default)]
    reports: Vec<Report>,
}

/// Whether a report is listed: one the user has not hidden.
pub fn shown(prefs: &Prefs, id: &str) -> bool {
    !prefs.hidden_reports.contains(id)
}

/// Hides a report from the panel; the report itself stays open on the deck.
pub fn hide(prefs: &mut Prefs, id: &str) {
    prefs.hidden_reports.insert(id.to_string());
}

/// Hides every listed report at once; the reports themselves stay open on the deck.
pub fn hide_all(prefs: &mut Prefs, ids: impl IntoIterator<Item = String>) {
    prefs.hidden_reports.extend(ids);
}

/// Drawn from the window's prefs: the hidden ids outlive the window, so every × writes them back to disk.
pub fn draw(v: &serde_json::Value, prefs: &Prefs, cx: &mut Cx<State>) -> El {
    let view = Reports::deserialize(v).unwrap_or_default();
    let dark = cx.system_dark();
    let t = tok::theme(dark);
    let listed: Vec<&Report> = view
        .reports
        .iter()
        .filter(|one| shown(prefs, &one.id))
        .collect();
    // The panel's header is the layout's (S20).
    let mut panel = col().key("reports").gap(space::within);
    if listed.is_empty() {
        let none = if view.reports.is_empty() {
            "no reports"
        } else {
            "all hidden"
        };
        return panel.child(theme::empty(none, "reports-none", dark));
    }
    let last = listed.len() - 1;
    let ids: Vec<String> = listed.iter().map(|one| one.id.clone()).collect();
    // At the list's head, as Mark all seen heads the notifications, so a long list never pushes it
    // out of reach (QA, 2026-11-30): every listed report, one press, a hairline under it.
    panel = panel
        .child(
            theme::control(underlined("Hide all", t.text_secondary), dark)
                .key("reports-hide-all")
                .font(type_::BODY)
                .mr(space::s4)
                .self_end()
                .role("button")
                .on_press(move |s: &mut State| {
                    hide_all(&mut s.prefs, ids.iter().cloned());
                    keep(&s.prefs);
                }),
        )
        .child(theme::rule(theme::Rule::Group, dark).key("reports-hide-all-rule"));
    for (i, one) in listed.into_iter().enumerate() {
        let (open, hidden) = (one.id.clone(), one.id.clone());
        // A list row's height as its least, as the notifications' row, so a wrapped title grows it.
        let mut line = row()
            .w_full()
            .min_h(size::row)
            .pl(space::s3)
            .pr(space::s4)
            .items_center()
            .key(format!("report-{}", one.id))
            .gap(space::within)
            .child(
                theme::control(underlined(&one.title, t.text), dark)
                    .font(type_::BODY)
                    .role("link")
                    // Never cut: the line ends in what changed and the commit (spec 7).
                    .wrap()
                    .shrink()
                    .min_w(0.0)
                    .on_press(move |s: &mut State| open_from(s, "reports", &open)),
            );
        // deck.css `.reports-list .open`: the word just after the title, in the waiting colour.
        if one.open {
            line = line.child(
                text("open")
                    .key(format!("report-{}-open", one.id))
                    .font(type_::BODY)
                    .color(theme::tokens(dark).state.waiting),
            );
        }
        // The rest of the row, so the × stays at its end whatever the title's width.
        panel = panel.child(
            line.child(el().grow(1.0)).child(
                theme::control(text("×"), dark)
                    .key(format!("report-{}-hide", one.id))
                    .label(OFF)
                    .help(OFF)
                    .font(type_::BODY)
                    .color(t.text_secondary)
                    .role("button")
                    .on_press(move |s: &mut State| {
                        if names(s, "reports", &hidden) {
                            hide(&mut s.prefs, &hidden);
                            keep(&s.prefs);
                        }
                    }),
            ),
        );
        // deck.css `.reports-list li`: a hairline between items, none after the last.
        if i != last {
            let key = format!("report-{}-rule", one.id);
            panel = panel.child(theme::rule(theme::Rule::Item, dark).key(key));
        }
    }
    panel
}
