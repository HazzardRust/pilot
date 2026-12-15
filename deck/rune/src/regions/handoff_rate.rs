//! The Hand-offs panel as `deck/view/handoff-rate.mjs` resolved it (handoff-rate S1): one row per local day,
//! newest first, with how many pilot hand-offs were posted and how each ended, then the totals of every day
//! the trace holds. The region carries counts and day strings only (L2); one that does not parse draws as none.

use rune::tok;
use rune::{Cx, El, col, row, text};
use serde::Deserialize;

use crate::app::State;
use crate::theme::{self, space, type_};

#[derive(Debug, Default, Deserialize)]
struct Counts {
    #[serde(default)]
    posted: u64,
    #[serde(default)]
    completed: u64,
    #[serde(default)]
    failed: u64,
    #[serde(default)]
    letgo: u64,
    #[serde(default)]
    open: u64,
}

#[derive(Debug, Deserialize)]
struct Day {
    day: String,
    #[serde(flatten)]
    counts: Counts,
}

#[derive(Debug, Default, Deserialize)]
struct Rate {
    #[serde(default)]
    days: Vec<Day>,
    #[serde(default)]
    totals: Counts,
}

/// The columns after the day, in the order each row draws its counts.
const HEADS: [&str; 5] = ["Posted", "Done", "Failed", "Let go", "Open"];

/// The day column's width in glyphs: a day draws as `MM-DD`, since the panel's 14 days need no year.
const DAY_CH: f32 = 5.0;
/// A glyph's advance as a share of the mono face's size, rounded up so a day is never cut (`tabs.rs`).
const DAY_ADVANCE: f32 = 0.7;
/// Posted's share of the counts' width, the others' being 1: the widest heading, so it is not cut at
/// the side area's default width.
const POSTED_SHARE: f32 = 1.4;

/// One line of the table: `first` (the day, or a heading) in the day column, then five cells sharing
/// the rest of the width.
fn line(
    key: String,
    first: &str,
    cells: [String; 5],
    font: rune::TextStyle,
    ink: rune::Color,
) -> El {
    let cell = |s: &str| text(s).font(font).color(ink).min_w(0.0).truncate();
    let day_w = DAY_CH * type_::BODY.mono().size * DAY_ADVANCE;
    cells.iter().enumerate().fold(
        theme::list_row(row())
            .key(key)
            .gap(space::within)
            .child(cell(first).w(day_w)),
        |line, (i, value)| line.child(cell(value).grow(if i == 0 { POSTED_SHARE } else { 1.0 })),
    )
}

/// `YYYY-MM-DD` as `MM-DD`; any other string as it came.
fn short_day(day: &str) -> &str {
    match day.get(5..) {
        Some(rest) if day.len() == 10 => rest,
        _ => day,
    }
}

fn figures(c: &Counts) -> [String; 5] {
    [c.posted, c.completed, c.failed, c.letgo, c.open].map(|n| n.to_string())
}

pub fn draw(v: &serde_json::Value, cx: &mut Cx<State>) -> El {
    let rate = Rate::deserialize(v).unwrap_or_default();
    let dark = cx.system_dark();
    let t = tok::theme(dark);
    // The panel's header is the layout's (S20).
    let mut panel = col().key("handoffs").gap(space::within);
    if rate.days.is_empty() {
        return panel.child(theme::empty("no hand-offs", "handoffs-none", dark));
    }
    let body = type_::BODY.mono();
    panel = panel.child(line(
        "handoffs-head".into(),
        "Day",
        HEADS.map(String::from),
        type_::CAPTION,
        t.text_secondary,
    ));
    for day in &rate.days {
        let key = format!("handoffs-day-{}", day.day);
        let shown = short_day(&day.day);
        panel = panel.child(line(key, shown, figures(&day.counts), body, t.text));
    }
    panel
        .child(theme::rule(theme::Rule::Group, dark).key("handoffs-rule"))
        .child(line(
            "handoffs-totals".into(),
            "All",
            figures(&rate.totals),
            body,
            t.text_secondary,
        ))
}
