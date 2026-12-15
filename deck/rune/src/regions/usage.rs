//! The header's usage readout (spec 2): the chosen deck's ctx, and the account's session and weekly
//! figures, each in the band the page draws it in (`deck/ui/js/usage.mjs`), as the view resolved
//! them (`deck/view/usage.mjs`). The figures move without a change to the store, so `poll` reads the
//! whole view again every 30 s, as the page polls `/api/usage`, so every figure still comes by the
//! view (L2) and on the same `seq` as every other region.

use std::time::{Duration, Instant};

use crate::theme::type_;
use rune::tok;
use rune::{Color, Cx, El, Tx, row, text};
use serde::Deserialize;

use crate::app::State;
use crate::theme::{self, space};

/// The page's poll interval (`USAGE_EVERY`).
const EVERY: Duration = Duration::from_secs(30);

/// When the next read is due.
#[derive(Debug, Default)]
pub struct Local {
    due: Option<Instant>,
}

/// The page's own percentage bands, mirrored by `deck/ui/js/usage.mjs`, for the session and weekly
/// figures. `ctx` is a token count banded on the guard's marks instead (ADR 0264, `ctx_band`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Band {
    Fine,
    Warm,
    High,
    Critical,
}

/// fine below 80, warm from 80, high from 90, critical from 95.
pub fn band(pct: f32) -> Band {
    match pct {
        p if p >= 95.0 => Band::Critical,
        p if p >= 90.0 => Band::High,
        p if p >= 80.0 => Band::Warm,
        _ => Band::Fine,
    }
}

/// The band of a ctx count, as the view names it: the status line's `colourFor` on the guard's
/// marks (ADR 0264). Its hard band is the line's bold red, the page's `usage-high`, so it maps onto
/// the percentage bands' inks rather than adding a fourth.
pub fn ctx_band(name: &str) -> Option<Band> {
    match name {
        "fine" => Some(Band::Fine),
        "warm" => Some(Band::Warm),
        "critical" => Some(Band::High),
        _ => None,
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Usage {
    /// The status line's count, `173k`, never a percentage (ADR 0264).
    ctx: Option<String>,
    ctx_band: Option<String>,
    session: Option<f32>,
    weekly: Option<f32>,
    resets: Option<String>,
}

/// From the window's poll: every 30 s asks the live reader for the whole view again, so the figures
/// land with every other region on one `seq` (spec 6a, L2), and sets the next wake.
pub fn poll(s: &mut State, tx: &mut Tx) {
    let now = Instant::now();
    // The first view was read at load: the first poll only sets the clock.
    let due = *s.regions.usage.due.get_or_insert(now + EVERY);
    if now >= due {
        s.regions.usage.due = Some(now + EVERY);
        if let Some(live) = &s.live {
            live.ask(&s.query);
        }
    }
    // A one-shot wake, asked again on every poll, so an idle window still reads every 30 s.
    let due = s.regions.usage.due.unwrap_or(now + EVERY);
    tx.wake_after(due.saturating_duration_since(now));
}

pub fn draw(v: &serde_json::Value, _: &Local, cx: &mut Cx<State>) -> El {
    // A region the view cannot be read as draws every figure unknown rather than taking the window down.
    let usage = Usage::deserialize(v).unwrap_or_default();
    let dark = cx.system_dark();
    let (t, k) = (tok::theme(dark), theme::tokens(dark));
    // The page's readout (deck.css `.usage`): one line of the body size in the mono family, labels
    // quiet and each figure in its band, the user's target on the walkthrough of 2026-11-21.
    let face = type_::BODY.mono();
    // A figure the deck could not get is not a green one: no band at all.
    let reading = |key: &str, label: &str, shown: Option<(String, Option<Band>)>| {
        let figure = match shown {
            None => theme::content(text("unknown").font(face).color(t.text_secondary), dark),
            Some((said, None)) => {
                theme::content(text(said).font(face).color(t.text_secondary), dark)
            }
            Some((said, Some(band))) => {
                let ink: Color = match band {
                    Band::Fine => k.usage.fine,
                    Band::Warm => k.usage.warm,
                    Band::High => k.usage.high,
                    Band::Critical => k.usage.critical,
                };
                let figure = theme::content(text(said).font(face).color(ink), dark);
                if band == Band::Critical {
                    row()
                        .fill(k.usage.critical_bg)
                        .padding(space::s2)
                        .child(figure)
                } else {
                    figure
                }
            }
        };
        row()
            .key(format!("usage-{key}"))
            .items_center()
            .gap(space::within)
            .child(text(label).font(face).color(k.quiet))
            .child(figure)
    };
    let mut readout = row()
        .key("usage")
        .role("status")
        .items_center()
        .gap(space::between);
    // ctx is a deck's: none on the overview, and none for a deck whose session has not reported. It
    // reads the main agent's context only, so it says so (the user, 2026-11-21).
    if let Some(count) = usage.ctx {
        let band = usage.ctx_band.as_deref().and_then(ctx_band);
        readout = readout.child(reading("ctx", "pilot ctx", Some((count, band))));
    }
    let pct = |pct: Option<f32>| pct.map(|pct| (format!("{pct:.0}%"), Some(band(pct))));
    // The reset is said inside its reading, a word after the figure, as the page's `<small>` is.
    let mut session = reading("session", "session", pct(usage.session));
    if let Some(resets) = &usage.resets {
        session = session.child(theme::content(
            text(format!("resets {resets}")).font(face).color(k.quiet),
            dark,
        ));
    }
    readout
        .child(session)
        .child(reading("weekly", "weekly", pct(usage.weekly)))
}
