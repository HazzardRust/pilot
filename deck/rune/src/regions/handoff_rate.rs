//! The Hand-offs panel as `deck/view/handoff-rate.mjs` resolved it (handoff-rate S1, S2): one row per local day,
//! newest first, with how many pilot hand-offs were posted, how each ended and how many crew hand-offs there
//! were, then the totals of every day the trace holds, then each ticket with its crew hand-offs, then the
//! newest hand-offs with their token figures, those under the advisory mark marked early (S4). The region
//! carries counts, day strings, item ids and token figures only (L2); one that does not parse draws as none.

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
    #[serde(default)]
    crew: u64,
}

#[derive(Debug, Deserialize)]
struct Day {
    day: String,
    #[serde(flatten)]
    counts: Counts,
}

#[derive(Debug, Deserialize)]
struct TicketCount {
    ticket: String,
    #[serde(default)]
    crew: u64,
}

#[derive(Debug, Deserialize)]
struct Handoff {
    id: String,
    /// Its local time, `MM-DD HH:MM`, as the region resolved it.
    #[serde(default)]
    when: String,
    #[serde(default)]
    kind: String,
    #[serde(default)]
    outcome: Option<String>,
    #[serde(default)]
    tokens: Option<u64>,
    #[serde(default)]
    early: bool,
}

#[derive(Debug, Default, Deserialize)]
struct Rate {
    #[serde(default)]
    handoffs: Vec<Handoff>,
    #[serde(default)]
    days: Vec<Day>,
    #[serde(default)]
    totals: Counts,
    #[serde(default)]
    tickets: Vec<TicketCount>,
}

/// The columns after the day, in the order each row draws its counts: words short enough to read whole
/// at the side area's default width. A let-go hand-off is an idle one (A4).
const HEADS: [&str; 6] = ["Sent", "Done", "Fail", "Idle", "Open", "Crew"];

/// A listed hand-off in the table's words: a pilot one by its outcome, a crew one (which has none) as
/// Crew, so one column says both what it was and how it ended.
fn outcome_word(h: &Handoff) -> &str {
    match h.outcome.as_deref() {
        Some("completed") => HEADS[1],
        Some("failed") => HEADS[2],
        Some("letgo") => HEADS[3],
        Some("open") => HEADS[4],
        Some(other) => other,
        None if h.kind == "crew" => HEADS[5],
        None => "–",
    }
}

/// The day column's width in glyphs: a day draws as `MM-DD`, since the panel's 14 days need no year.
const DAY_CH: f32 = 5.0;
/// A glyph's advance as a share of the mono face's size, rounded up so a day is never cut (`tabs.rs`).
const DAY_ADVANCE: f32 = 0.7;

/// One line of the table: `first` (the day, or a heading) in the day column, then six cells sharing
/// the rest of the width.
fn line(
    key: String,
    first: &str,
    cells: [String; 6],
    font: rune::TextStyle,
    ink: rune::Color,
) -> El {
    let cell = |s: &str| text(s).font(font).color(ink).min_w(0.0).truncate();
    let day_w = DAY_CH * type_::BODY.mono().size * DAY_ADVANCE;
    cells.iter().fold(
        theme::list_row(row())
            .key(key)
            .gap(space::s2)
            .child(cell(first).w(day_w)),
        |line, value| line.child(cell(value).grow(1.0)),
    )
}

/// `YYYY-MM-DD` as `MM-DD`; any other string as it came.
fn short_day(day: &str) -> &str {
    match day.get(5..) {
        Some(rest) if day.len() == 10 => rest,
        _ => day,
    }
}

fn figures(c: &Counts) -> [String; 6] {
    [c.posted, c.completed, c.failed, c.letgo, c.open, c.crew].map(|n| n.to_string())
}

/// One ticket's line: its item id (or a heading), then its crew hand-offs.
fn ticket_line(
    key: String,
    ticket: &str,
    crew: &str,
    font: rune::TextStyle,
    ink: rune::Color,
) -> El {
    theme::list_row(row())
        .key(key)
        .gap(space::within)
        .child(
            text(ticket)
                .font(font)
                .color(ink)
                .min_w(0.0)
                .truncate()
                .grow(1.0),
        )
        .child(text(crew).font(font).color(ink))
}

/// A token count with thousands separators (`231,000`), or `–` for a hand-off whose row holds none.
fn figure(tokens: Option<u64>) -> String {
    let Some(n) = tokens else {
        return "–".into();
    };
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// One hand-off's line: when it was posted, what it was or how it ended (in the table's words), its
/// token figure, and `early` when it was made under the mark. Each cell's share is its widest text in
/// mono glyphs (`MM-DD HH:MM`, `Done`, `231,000`, `early`), so the line reads whole at the default width.
fn handoff_line(h: &Handoff, font: rune::TextStyle, ink: rune::Color) -> El {
    let cell = |s: &str, share: f32| {
        text(s)
            .font(font)
            .color(ink)
            .min_w(0.0)
            .truncate()
            .grow(share)
    };
    theme::list_row(row())
        .key(format!("handoffs-row-{}", h.id))
        .gap(space::s2)
        .child(cell(&h.when, 11.0))
        .child(cell(outcome_word(h), 4.0))
        .child(cell(&figure(h.tokens), 7.0))
        .child(cell(if h.early { "early" } else { "" }, 5.0))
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
    panel = panel
        .child(theme::rule(theme::Rule::Group, dark).key("handoffs-rule"))
        .child(line(
            "handoffs-totals".into(),
            "All",
            figures(&rate.totals),
            body,
            t.text_secondary,
        ));
    if !rate.tickets.is_empty() {
        panel = panel
            .child(theme::rule(theme::Rule::Group, dark).key("handoffs-tickets-rule"))
            .child(ticket_line(
                "handoffs-tickets-head".into(),
                "Ticket",
                "Crew",
                type_::CAPTION,
                t.text_secondary,
            ));
        for ticket in &rate.tickets {
            let key = format!("handoffs-ticket-{}", ticket.ticket);
            let crew = ticket.crew.to_string();
            panel = panel.child(ticket_line(key, &ticket.ticket, &crew, body, t.text));
        }
    }
    if !rate.handoffs.is_empty() {
        panel = panel
            .child(theme::rule(theme::Rule::Group, dark).key("handoffs-list-rule"))
            .child(
                theme::list_row(row())
                    .key("handoffs-list-head")
                    .child(text("Newest").font(type_::CAPTION).color(t.text_secondary)),
            );
        for h in &rate.handoffs {
            panel = panel.child(handoff_line(h, body, t.text));
        }
    }
    panel
}
