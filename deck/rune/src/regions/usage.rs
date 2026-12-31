//! The page's usage line, above the deck tabs or under a thread's head, `ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h`, drawn from the
//! segments the view answers (`deck/view/usage.mjs`): the figures, words and bands are decided once,
//! in `hooks/lib/usage-line.js`, and only drawn here. The figures move without a change to the store,
//! so `poll` reads the whole view again every 30 s, as the page polls `/api/usage`, so every figure
//! still comes by the view (L2) and on the same `seq` as every other region.

use std::time::{SystemTime, UNIX_EPOCH};

use crate::theme::type_;
use rune::{Color, Cx, El, Tx, row, text};
use serde::{Deserialize, Deserializer};

use crate::app::State;
use crate::theme::{self, space};

/// The page's poll interval (`USAGE_EVERY`), in seconds.
const EVERY: f64 = 30.0;

/// When the next read is due, on the window's clock.
#[derive(Debug, Default)]
pub struct Local {
    due: Option<f64>,
}

/// The view's `{ line }`, one entry per segment, in the order they are drawn.
#[derive(Debug, Deserialize)]
struct Line {
    line: Vec<Segment>,
}

/// `Segment` of `hooks/lib/usage-line.js`. No `pct` is no reading, drawn `unknown`; past `until`
/// (epoch ms) the reading is no longer true, and is drawn so too.
#[derive(Debug, Default, Deserialize)]
struct Segment {
    key: String,
    pct: Option<String>,
    #[serde(default, deserialize_with = "by_name")]
    band: Option<Band>,
    detail: Option<String>,
    until: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Band {
    Fine,
    Warm,
    High,
    Critical,
}

/// A band this build does not know is no band, drawn grey, rather than a line it cannot read.
fn by_name<'de, D: Deserializer<'de>>(from: D) -> Result<Option<Band>, D::Error> {
    let name = Option::<String>::deserialize(from)?;
    Ok(match name.as_deref() {
        Some("fine") => Some(Band::Fine),
        Some("warm") => Some(Band::Warm),
        Some("high") => Some(Band::High),
        Some("critical") => Some(Band::Critical),
        _ => None,
    })
}

/// From the window's poll: every 30 s asks the live reader for the whole view again, so the figures
/// land with every other region on one `seq` (spec 6a, L2), and sets the next wake. True when it
/// was due: the window is drawn again even if the deck does not answer, so a segment past its
/// `until` turns unknown.
pub fn poll(s: &mut State, clock: f64, tx: &mut Tx) -> bool {
    // The first view was read at load: the first poll only sets the clock.
    let due = *s.regions.usage.due.get_or_insert(clock + EVERY);
    let read = clock >= due;
    if read {
        s.regions.usage.due = Some(clock + EVERY);
        if let Some(live) = &s.live {
            live.ask(&s.query);
        }
    }
    // A one-shot wake, asked again on every poll, so an idle window still reads every 30 s.
    tx.wake_at(s.regions.usage.due.unwrap_or(clock + EVERY));
    read
}

fn now_ms() -> i64 {
    // A clock before 1970 has passed no `until`.
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as i64)
}

pub fn draw(v: &serde_json::Value, _: &Local, cx: &mut Cx<State>) -> El {
    // A view this build cannot read (an older deck's) draws the account's figures unknown rather
    // than taking the window down.
    let line = Line::deserialize(v).map_or_else(
        |_| {
            let unknown = |key: &str| Segment {
                key: key.into(),
                ..Segment::default()
            };
            vec![unknown("ses"), unknown("wk")]
        },
        |usage| usage.line,
    );
    let dark = cx.system_dark();
    let k = theme::tokens(dark);
    let now = now_ms();
    // One grey, and only the percentages bold and coloured, as the page's `.usage` (deck.css).
    let grey = |said: String| text(said).font(type_::BODY.mono()).color(k.quiet);
    let percentage = |pct: String, band: Option<Band>| {
        let ink: Color = match band {
            None => k.quiet,
            Some(Band::Fine) => k.usage.fine,
            Some(Band::Warm) => k.usage.warm,
            Some(Band::High) => k.usage.high,
            Some(Band::Critical) => k.usage.critical,
        };
        let figure = theme::content(text(pct).font(type_::HEADER.mono()).color(ink), dark);
        if band == Some(Band::Critical) {
            row()
                .fill(k.usage.critical_bg)
                .padding(space::s2)
                .child(figure)
        } else {
            figure
        }
    };
    let mut readout = row()
        .key("usage")
        .role("status")
        .items_center()
        .flex_wrap()
        .gap(space::within);
    for (at, segment) in line.into_iter().enumerate() {
        if at > 0 {
            readout = readout.child(grey("-".into()));
        }
        let mut shown = row()
            .key(format!("usage-{}", segment.key))
            .items_center()
            .gap(space::within)
            .child(grey(segment.key));
        let over = segment.until.is_some_and(|until| until <= now);
        match segment.pct.filter(|_| !over) {
            None => shown = shown.child(theme::content(grey("unknown".into()), dark)),
            Some(pct) => {
                shown = shown.child(percentage(pct, segment.band));
                if let Some(detail) = segment.detail {
                    shown = shown.child(theme::content(grey(detail), dark));
                }
            }
        }
        readout = readout.child(shown);
    }
    readout
}
