//! The queue's cards and state lines as `deck/view/queue.mjs` resolved them: every word drawn is the view's,
//! never a kind matched here (L2, spec 11).

use std::collections::BTreeMap;
use std::f32::consts::FRAC_PI_2;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::theme::type_;
use rune::tok;
use rune::{Color, Cx, El, SpringPair, Transition, col, icon, row, text};
use rune_kit::glyphs;
use serde::Deserialize;

use crate::act::{self, Action};
use crate::app::State;
use crate::regions::notifications::open_thread;
use crate::regions::reply::Drafts;
use crate::theme::{self, Tokens, motion, size, space};

/// The `act::send` key a card's reply goes under, before the card's id.
const SENT: &str = "reply-card-";

/// The queue's window state; `confirming` is (card id, label).
#[derive(Debug, Default)]
pub struct Local {
    pub sent: BTreeMap<String, String>,
    pub refused: BTreeMap<String, String>,
    pub confirming: Option<(String, String)>,
    /// The fold under the cards, shut until its summary is pressed (spec 15); this window's only.
    pub fold_open: bool,
    /// The card whose Close is asking, as the thread page's Close does before it posts.
    pub closing: Option<String>,
}

const TEACH_ME: &str = "Teach me";
const UNSENT: &str = "Your unsent reply will be dropped.";

/// A card's answered reply: a refusal puts its words on the card and its options back.
pub fn answered(q: &mut Local, key: &str, refused: Option<String>) {
    if let (Some(id), Some(reason)) = (key.strip_prefix(SENT), refused) {
        q.sent.remove(id);
        q.refused.insert(id.into(), reason);
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct TabRef {
    pub code: String,
    pub href: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Opt {
    pub label: String,
    pub confirm: bool,
    /// The pilot's recommended answer, drawn with the quiet "(recommended)" mark (spec 10).
    pub recommended: bool,
    pub ask: String,
    pub yes: String,
}

/// How many of a steps thread's steps the user has still to tick, of how many (fewest-user-steps spec 6).
#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub struct Owed {
    pub owed: u32,
    pub total: u32,
}

/// One card as the view sends it; `sent`, `refused` and `confirming` are this window's, set from `Local`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Card {
    pub id: String,
    pub title: String,
    pub accent: String,
    pub state: String,
    pub tone: String,
    pub kind: String,
    pub at: Option<String>,
    /// The ticket line, `<ticket title> <standing>`, on every card that belongs to a ticket (A2).
    pub ticket: Option<String>,
    pub excerpt: String,
    pub tab: Option<TabRef>,
    pub options: Vec<Opt>,
    /// An open steps thread: the card draws a Done that closes it and its ticket.
    pub done: bool,
    /// The same open steps thread's count, drawn `<owed> of <total> owed` on its kind line.
    pub steps: Option<Owed>,
    /// An open user thread: the card draws a Close that asks first (spec 13).
    pub closable: bool,
    #[serde(skip)]
    pub closing: bool,
    #[serde(skip)]
    pub sent: Option<String>,
    #[serde(skip)]
    pub refused: Option<String>,
    #[serde(skip)]
    pub confirming: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
struct Line {
    state: String,
    name: Option<String>,
    ticket: Option<String>,
    since: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Queue {
    ended: Option<String>,
    cards: Vec<Card>,
    /// The threads behind another ticket (ADR 0204), drawn under the cards behind `fold_summary`.
    folded: Vec<Card>,
    /// The fold's count in the HTML home's words (`foldSummary`, L7); absent with nothing folded.
    fold_summary: Option<String>,
    state_lines: Vec<Line>,
}

pub(super) fn accent(t: &Tokens, name: &str) -> Color {
    match name {
        "green" => t.accent.green,
        "yellow" => t.accent.yellow,
        "red" => t.accent.red,
        // The small jobs' queue is drawn in the page's blue (deck.css `[data-queue="small"]`).
        "blue" | "small" => t.accent.blue,
        _ => t.accent.plain,
    }
}

fn tone(t: &Tokens, name: &str) -> Color {
    match name {
        "pilot" => t.state.pilot,
        "resolved" => t.state.resolved,
        "unacknowledged" => t.state.unacknowledged,
        _ => t.state.waiting,
    }
}

/// Whole seconds since the epoch of an ISO stamp the deck writes (`2026-11-19T22:48:02.883Z`).
fn epoch_secs(iso: &str) -> Option<i64> {
    let b = iso.as_bytes();
    let digits = |from: usize, to: usize| -> Option<i64> {
        let part = b.get(from..to)?;
        part.iter()
            .all(u8::is_ascii_digit)
            .then(|| part.iter().fold(0, |n, d| n * 10 + i64::from(d - b'0')))
    };
    let (y, m, d) = (digits(0, 4)?, digits(5, 7)?, digits(8, 10)?);
    let (h, min, s) = (digits(11, 13)?, digits(14, 16)?, digits(17, 19)?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || h > 23 || min > 59 || s > 60 {
        return None;
    }
    // Days from the civil calendar (Hinnant), the year starting in March.
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + h * 3_600 + min * 60 + s)
}

/// How long ago an ISO stamp was, as "4m", "2h5m" or "3d4h"; "0m" under a minute or in the
/// future; empty when there is no stamp or it is not one the deck writes. The exact stamp stays on hover.
pub fn since(iso: Option<&str>, now: SystemTime) -> String {
    let Some(then) = iso.and_then(epoch_secs) else {
        return String::new();
    };
    let now = now
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX));
    let mins = (now - then).max(0) / 60;
    match mins {
        0..=59 => format!("{mins}m"),
        60..=1_439 => format!("{}h{}m", mins / 60, mins % 60),
        _ => format!("{}d{}h", mins / 1_440, mins % 1_440 / 60),
    }
}

/// The start of the minute it is, which a kept side pane measures its ages from: they move on once a minute,
/// together, and the pane is built again for each (rune-memory E11).
pub fn this_minute() -> SystemTime {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    UNIX_EPOCH + std::time::Duration::from_secs(now - now % 60)
}

/// A card sends once, shown sent at once; its answer comes back through `answered`.
fn press(s: &mut State, id: &str, label: &str) {
    let q = &mut s.regions.queue;
    q.confirming = None;
    q.closing = None;
    if q.sent.contains_key(id) {
        return;
    }
    q.refused.remove(id);
    q.sent.insert(id.into(), label.into());
    let reply = Action::Reply {
        id: id.into(),
        text: String::new(),
        choice: Some(label.into()),
        files: Vec::new(),
    };
    act::send(&mut s.pending, &format!("{SENT}{id}"), reply);
}

/// Done on a steps card: the thread closed at once, no confirm, as the thread page's Done posts; the
/// deck closes its ticket in the same write. One press in flight per card.
fn done(s: &mut State, id: &str) {
    let close = Action::Close { id: id.into() };
    act::send(&mut s.pending, &format!("{SENT}{id}"), close);
}

/// The indices of a card's options in drawn order: the deck's own Teach me last, as inside the thread.
fn drawn_order(c: &Card) -> Vec<usize> {
    let (teach, rest): (Vec<usize>, Vec<usize>) =
        (0..c.options.len()).partition(|&i| c.options[i].label == TEACH_ME);
    rest.into_iter().chain(teach).collect()
}

/// A user thread's Close on its card (spec 13): it asks first, as the thread page's does, and says so
/// when that thread's reply box holds words or files not sent. `None` unless the view marked the card closable.
pub fn card_close(c: &Card, drafts: &Drafts, dark: bool) -> Option<El> {
    if !c.closable {
        return None;
    }
    let (t, ui) = (theme::tokens(dark), tok::theme(dark));
    let key = |part: &str| format!("card-{}-{part}", c.id);
    let button = |part: &str, label: &str| {
        theme::control(row(), dark)
            .key(key(part))
            .role("button")
            .label(label)
            .padding(space::pad)
            .border(1.0, t.rule)
            .fill(ui.card)
            .child(text(label).font(type_::CAPTION).color(ui.text))
    };
    let id = c.id.clone();
    if !c.closing {
        return Some(row().child(button("close", "Close").on_press_tx(
            move |s: &mut State, tx: &mut rune::Tx| {
                tx.instant();
                s.regions.queue.closing = Some(id.clone());
            },
        )));
    }
    let ask = if drafts.holds(&c.id) {
        format!("Close this thread? {UNSENT}")
    } else {
        "Close this thread?".to_string()
    };
    let yes = button("close-yes", "Confirm").autofocus().on_press_tx(
        move |s: &mut State, tx: &mut rune::Tx| {
            tx.instant();
            s.regions.queue.closing = None;
            done(s, &id);
        },
    );
    Some(
        row()
            .key(key("close-confirm"))
            .gap(space::within)
            .child(
                text(ask)
                    .key(key("close-sure"))
                    .font(type_::CAPTION)
                    .color(ui.text),
            )
            .child(yes)
            .modal_tx(true, |s: &mut State, tx: &mut rune::Tx| {
                tx.instant();
                s.regions.queue.closing = None;
            }),
    )
}

/// One card, reused by the history region (S18): a settled card has no box of its own to warn of.
pub fn card(c: &Card, cx: &mut Cx<State>) -> El {
    card_with(c, &Drafts::default(), cx)
}

fn card_with(c: &Card, drafts: &Drafts, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let (t, ui) = (theme::tokens(dark), tok::theme(dark));
    let key = |part: &str| format!("card-{}-{part}", c.id);
    // The kind line is part of the way into the thread below, a label, so it is not selectable.
    let said = |words: String, ink: Color| text(words).font(type_::CAPTION).color(ink);
    // A ticket line too long for the card wraps the kind line onto a second line.
    let mut line = row()
        .gap(space::within)
        .flex_wrap()
        .child(said(c.state.clone(), tone(&t, &c.tone)).key(key("state")));
    if let Some(tab) = &c.tab {
        line = line.child(said(tab.code.clone(), t.quiet));
    }
    let mut when = said(since(c.at.as_deref(), SystemTime::now()), t.quiet);
    if let Some(at) = &c.at {
        when = when.help(at.as_str());
    }
    line = line.child(said(c.kind.clone(), t.quiet)).child(when);
    if let Some(ticket) = &c.ticket {
        line = line.child(said(ticket.clone(), t.quiet).key(key("ticket")));
    }
    // Last on the line, as the HTML card's kind line ends with it.
    if let Some(Owed { owed, total }) = c.steps {
        line = line.child(said(format!("{owed} of {total} owed"), t.quiet).key(key("owed")));
    }
    // The way into the thread: the title and the kind line above it, one target under one hover
    // (the walkthrough of 2026-11-21; the page's link is the title alone).
    let to = c.id.clone();
    let open = theme::control(col(), dark)
        .key(key("title"))
        .label(c.title.as_str())
        .role("link")
        .gap(space::within)
        // The tint reaches a step past the words, and the margin takes the step back, so the words
        // stay level with the excerpt (the walkthrough of 2026-11-21).
        .py(space::s2)
        .px(space::s3)
        .my(-space::s2)
        .mx(-space::s3)
        .child(line)
        .child(text(&c.title).font(type_::TITLE).color(ui.text))
        .on_press(move |s: &mut State| open_thread(s, &to));
    let mut body = col().grow(1.0).gap(space::within).child(open);
    if !c.excerpt.is_empty() {
        // The view has cut the preview; it is drawn as the page renders it, markdown (L8).
        body = body.child(theme::markdown(c.excerpt.as_str(), dark).key(key("excerpt")));
    }
    let button = |part: String, label: &str, sent: bool| {
        let (fill, ink) = if sent {
            (t.state.pilot, theme::pressed_ink(dark))
        } else {
            (ui.card, ui.text)
        };
        theme::control(row(), dark)
            .key(key(&part))
            .padding(space::pad)
            .border(1.0, t.rule)
            .fill(fill)
            .child(text(label).font(type_::CAPTION).color(ink))
    };
    let spent = c.sent.is_some();
    let asking = c
        .options
        .iter()
        .find(|opt| !spent && opt.confirm && c.confirming.as_deref() == Some(opt.label.as_str()));
    if let Some(opt) = asking {
        // The page's confirm in place (`confirm.mjs`): a press elsewhere, or Escape, backs out.
        let (id, label) = (c.id.clone(), opt.label.clone());
        let yes = button("yes".into(), &opt.yes, false)
            .autofocus()
            .on_press_tx(move |s: &mut State, tx: &mut rune::Tx| {
                tx.instant();
                press(s, &id, &label);
            });
        body = body.child(
            row()
                .key(key("confirm"))
                .gap(space::within)
                .child(
                    text(&opt.ask)
                        .key(key("sure"))
                        .font(type_::CAPTION)
                        .color(ui.text),
                )
                .child(yes)
                .modal_tx(true, |s: &mut State, tx: &mut rune::Tx| {
                    tx.instant();
                    s.regions.queue.confirming = None;
                }),
        );
    } else if !c.options.is_empty() {
        let options = drawn_order(c).into_iter().map(|i| (i, &c.options[i])).fold(
            row().gap(space::within),
            |options, (i, opt)| {
                let sent = c.sent.as_deref() == Some(opt.label.as_str());
                let mut button = button(format!("opt-{i}"), &opt.label, sent).disabled(spent);
                if opt.recommended {
                    button = button.gap(space::within).child(
                        text("(recommended)")
                            .key(key(&format!("opt-{i}-recommended")))
                            .font(type_::CAPTION)
                            .color(t.quiet),
                    );
                }
                if !spent {
                    let (id, label, confirm) = (c.id.clone(), opt.label.clone(), opt.confirm);
                    // Instant: the press is shown in the frame it lands in, not eased toward (spec 5).
                    button = button.on_press_tx(move |s: &mut State, tx: &mut rune::Tx| {
                        tx.instant();
                        if confirm {
                            s.regions.queue.confirming = Some((id.clone(), label.clone()));
                        } else {
                            press(s, &id, &label);
                        }
                    });
                }
                options.child(button)
            },
        );
        body = body.child(options);
    }
    if c.done {
        let id = c.id.clone();
        let press = button("done".into(), "Done", false)
            .role("button")
            .label("Done")
            .on_press(move |s: &mut State| done(s, &id));
        body = body.child(row().child(press));
    }
    if let Some(close) = card_close(c, drafts, dark) {
        body = body.child(close);
    }
    if let Some(reason) = &c.refused {
        body = body.child(theme::content(
            text(reason)
                .key(key("refused"))
                .font(type_::BODY)
                .color(t.state.unacknowledged)
                .wrap(),
            dark,
        ));
    }
    let arrive = Transition::offset(0.0, space::s3)
        .combined(Transition::opacity())
        .springs(SpringPair::new(motion::card, motion::card));
    row()
        .key(format!("card-{}", c.id))
        .role("article")
        .w_full()
        .gap(space::pad)
        .padding(space::pad)
        .radius(theme::radius::button)
        .fill(ui.card)
        .transition(arrive)
        .child(col().w(size::ribbon).h_full().fill(accent(&t, &c.accent)))
        .child(body)
}

/// One status line in three columns (L10): the state fixed and left, the name flexible and clipped, the
/// time fixed and right, `cols.gap` apart.
fn state_line(i: usize, l: &Line, t: &Tokens, ink: Color, dark: bool) -> El {
    let ch = type_::BODY.size * crate::layout::ADVANCE;
    let key = |part: &str| format!("line-{i}-{part}");
    let name = match (&l.name, &l.ticket) {
        (Some(name), Some(ticket)) => format!("{name}  {ticket}"),
        (Some(name), None) => name.clone(),
        (None, Some(ticket)) => ticket.clone(),
        (None, None) => String::new(),
    };
    row()
        .key(key("row"))
        .w_full()
        .h(space::row)
        .gap(space::cols.gap)
        .items_center()
        .child(theme::content(
            text(&l.state)
                .key(key("state"))
                .font(type_::CAPTION)
                .color(ink)
                .truncate()
                .w(space::cols.state_ch * ch),
            dark,
        ))
        .child(theme::content(
            text(name)
                .key(key("name"))
                .font(type_::CAPTION.mono())
                .color(ink)
                .truncate()
                .grow(1.0),
            dark,
        ))
        .child(theme::content(
            {
                // The age, the whole stamp on hover, as every other time in the window.
                let time = text(since(l.since.as_deref(), SystemTime::now()))
                    .key(key("time"))
                    .font(type_::CAPTION.mono())
                    .color(t.quiet)
                    .w(space::cols.time_ch * ch);
                match &l.since {
                    Some(at) => time.help(at.as_str()),
                    None => time,
                }
            },
            dark,
        ))
}

pub fn draw(v: &serde_json::Value, local: &Local, drafts: &Drafts, cx: &mut Cx<State>) -> El {
    // A region the view cannot be read as draws empty rather than taking the window down.
    let queue = Queue::deserialize(v).unwrap_or_default();
    let dark = cx.system_dark();
    let (t, ui) = (theme::tokens(dark), tok::theme(dark));
    let mut region = col().key("queue").w_full().gap(space::between);
    if let Some(ended) = &queue.ended {
        region = region.child(theme::content(
            text(ended).font(type_::BODY).color(t.quiet).wrap(),
            dark,
        ));
    }
    let mut cards = col().w_full().gap(space::pad);
    let drawn = |cards: El, c: &Card, cx: &mut Cx<State>| {
        let mut c = c.clone();
        c.sent = local.sent.get(&c.id).cloned();
        c.refused = local.refused.get(&c.id).cloned();
        c.confirming = local
            .confirming
            .as_ref()
            .filter(|(id, _)| *id == c.id)
            .map(|(_, label)| label.clone());
        c.closing = local.closing.as_deref() == Some(c.id.as_str());
        // deck.css's `article`: a hairline under each.
        cards
            .child(card_with(&c, drafts, cx))
            .child(theme::separator(dark))
    };
    for c in &queue.cards {
        cards = drawn(cards, c, cx);
    }
    // The fold under the cards (spec 15; render-pages.mjs `renderQueue`'s `<details class="fold">`): shut
    // and counted in the view's words, its cards drawn once its summary is pressed.
    if let Some(summary) = &queue.fold_summary {
        // The pane header's chevron (layout.rs), turned to point right while the fold is shut: the
        // caption face has no `▸`, which drew as a missing-glyph box in the walkthrough look.
        let turn = if local.fold_open { 0.0 } else { -FRAC_PI_2 };
        let ink = ui.text_secondary;
        cards = cards.child(
            theme::control(row(), dark)
                .key("queue-fold")
                .role("button")
                .label(summary.as_str())
                .gap(space::within)
                .self_start()
                .center_y()
                .child(
                    icon(&glyphs::CHEVRON_DOWN, space::s4)
                        .key("queue-fold-arrow")
                        .rotate(turn)
                        .color(ink),
                )
                .child(
                    text(summary)
                        .key("queue-fold-summary")
                        .font(type_::CAPTION)
                        .color(ink),
                )
                .on_press(|s: &mut State| {
                    let q = &mut s.regions.queue;
                    q.fold_open = !q.fold_open;
                }),
        );
        if local.fold_open {
            for c in &queue.folded {
                cards = drawn(cards, c, cx);
            }
        }
    }
    let lines = queue
        .state_lines
        .iter()
        .enumerate()
        .fold(col().w_full(), |lines, (i, l)| {
            lines.child(state_line(i, l, &t, ui.text_secondary, dark))
        });
    // Nothing waits only when cards and fold are both empty (spec 15), as the HTML home says it.
    if queue.cards.is_empty() && queue.folded.is_empty() && queue.ended.is_none() {
        region = region.child(theme::empty(
            "Nothing is waiting on you.",
            "queue-none",
            dark,
        ));
    }
    region.child(cards).child(lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn small_jobs_wear_the_pages_blue() {
        for dark in [false, true] {
            let t = crate::theme::tokens(dark);
            assert_eq!(accent(&t, "small"), t.accent.blue);
            assert_ne!(accent(&t, "small"), t.accent.plain);
        }
    }
}
