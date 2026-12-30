//! The queue's cards and state lines as `deck/view/queue.mjs` resolved them: every word drawn is the view's,
//! never a kind matched here (L2, spec 11).

use std::collections::BTreeMap;
use std::f32::consts::FRAC_PI_2;
use std::ops::Range;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::theme::type_;
use rune::tok;
use rune::{
    Color, Cx, El, Link, Span, SpringPair, TextCase, Transition, col, icon, rich, row, text,
};
use rune_kit::glyphs;
use serde::Deserialize;

use crate::act::{self, Action};
use crate::app::State;
use crate::regions::notifications::open_thread;
use crate::regions::reply::Drafts;
use crate::regions::tabs;
use crate::theme::{self, Tokens, motion, size, space};

/// The `act::send` key a card's reply goes under, before the card's id.
const SENT: &str = "reply-card-";

/// The queue's window state; `confirming` is (card id, label).
#[derive(Debug, Default)]
pub struct Local {
    pub sent: BTreeMap<String, Sent>,
    pub refused: BTreeMap<String, String>,
    pub confirming: Option<(String, String)>,
    /// The fold under the cards, shut until its summary is pressed (spec 15); this window's only.
    pub fold_open: bool,
    /// The card whose Close is asking, as the thread page's Close does before it posts.
    pub closing: Option<String>,
}

/// An answer this window sent. It holds its card's whole row until the view carries it, when the card's own
/// `sent` and `locked` say which buttons are live, so a Not yet stays pressable after a Sign off.
#[derive(Debug, Clone)]
pub struct Sent {
    label: String,
    /// The card's `at` when it was pressed: the answer is the thread's next word, so it moves this.
    at: Option<String>,
    answered: bool,
}

impl Sent {
    fn holds(&self, at: Option<&str>) -> bool {
        !self.answered || self.at.as_deref() == at
    }
}

const UNSENT: &str = "Your unsent reply will be dropped.";

/// A card's answered post: a refusal puts its words on the card and its buttons back.
pub fn answered(q: &mut Local, key: &str, refused: Option<String>) {
    let Some(id) = key.strip_prefix(SENT) else {
        return;
    };
    if let Some(reason) = refused {
        q.sent.remove(id);
        q.refused.insert(id.into(), reason);
    } else if let Some(sent) = q.sent.get_mut(id) {
        sent.answered = true;
    }
}

/// The run a card came from: its tab's name, and the repository whose tab a press opens.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct TabRef {
    pub code: String,
    pub run: String,
}

/// The ticket a card belongs to: its thread, its title and where it stands (A2).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Standing {
    pub id: String,
    pub title: String,
    pub words: String,
}

/// A stretch of one line: plain words, `code`, or a title that opens the thread `id`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Run {
    pub text: String,
    pub id: Option<String>,
    pub code: bool,
}

/// A user thread's Close: its label, and what it asks before `yes` closes it (spec 13).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Close {
    pub label: String,
    pub ask: String,
    pub yes: String,
}

/// One answer. `sent` and `locked` are the deck's own memory of a press; `dashed` and `quiet` mark a button
/// that answers nothing.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Opt {
    pub label: String,
    pub confirm: bool,
    pub ask: String,
    pub yes: String,
    /// The quiet words after the pilot's own pick (spec 10).
    pub mark: Option<String>,
    pub sent: bool,
    pub locked: bool,
    pub dashed: bool,
    pub quiet: bool,
}

/// One card as the view sends it, a part it leaves out not drawn; the skipped fields are this window's own,
/// set by `in_window`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Card {
    pub id: String,
    pub title: String,
    /// The ticket's name inside a "Next run:" title, set off from it.
    pub set_off: Option<String>,
    pub accent: String,
    pub settled: bool,
    pub state: String,
    pub tone: String,
    pub tab: Option<TabRef>,
    pub kind: String,
    pub badge: Option<String>,
    pub at: Option<String>,
    pub standing: Option<Standing>,
    /// What is still owed on it, last on the kind line.
    pub owed: Vec<String>,
    pub chain_note: Vec<Run>,
    pub note: Option<String>,
    pub excerpt: String,
    pub more: Option<String>,
    pub asked: Vec<Vec<Run>>,
    pub options: Vec<Opt>,
    pub sent_mark: Option<String>,
    pub dismiss: Option<String>,
    pub reply: Option<String>,
    pub close: Option<Close>,
    /// An open steps thread's Done, which closes it and its ticket.
    pub done_label: Option<String>,
    #[serde(skip)]
    pub closing: bool,
    #[serde(skip)]
    pub unsent: bool,
    #[serde(skip)]
    pub sent: Option<String>,
    #[serde(skip)]
    pub refused: Option<String>,
    #[serde(skip)]
    pub confirming: Option<String>,
}

impl Card {
    /// The card as this window has it: what it sent, what it is asking, and the reply box left unsent.
    pub(super) fn in_window(&self, q: &Local, drafts: &Drafts) -> Card {
        let sent = q.sent.get(&self.id);
        Card {
            closing: q.closing.as_deref() == Some(self.id.as_str()),
            unsent: drafts.holds(&self.id),
            sent: sent
                .filter(|sent| sent.holds(self.at.as_deref()))
                .map(|sent| sent.label.clone()),
            refused: q.refused.get(&self.id).cloned(),
            confirming: q
                .confirming
                .as_ref()
                .filter(|(id, _)| *id == self.id)
                .map(|(_, label)| label.clone()),
            ..self.clone()
        }
    }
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

/// Whole minutes from an ISO stamp to `now`, 0 in the future; none for a stamp the deck does not write.
fn minutes(iso: &str, now: SystemTime) -> Option<i64> {
    let then = epoch_secs(iso)?;
    let now = now
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX));
    Some((now - then).max(0) / 60)
}

/// How long ago an ISO stamp was, as "4m", "2h5m" or "3d4h"; "0m" under a minute or in the
/// future; empty when there is no stamp or it is not one the deck writes. The exact stamp stays on hover.
pub fn since(iso: Option<&str>, now: SystemTime) -> String {
    let Some(mins) = iso.and_then(|iso| minutes(iso, now)) else {
        return String::new();
    };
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

/// How long ago a stamp was, in the page's words (`js/time.mjs` `relative`): "now" under a minute, then
/// "1 min ago", hours, days and years, each floored. A stamp that is not one reads as it was sent.
/// The window redraws at least every 30 s (`usage::poll`), so it moves on by itself.
pub fn ago(iso: &str, now: SystemTime) -> String {
    let Some(mins) = minutes(iso, now) else {
        return iso.to_string();
    };
    let (n, unit) = match mins {
        0 => return "now".into(),
        1..=59 => (mins, "min"),
        60..=1_439 => (mins / 60, "hr"),
        1_440..=525_599 => (mins / 1_440, "day"),
        _ => (mins / 525_600, "yr"),
    };
    let s = if n == 1 { "" } else { "s" };
    format!("{n} {unit}{s} ago")
}

/// A card's press posts once and shows sent at once, its row spent (`Sent`); its answer comes back through
/// `answered`.
fn press(s: &mut State, id: &str, at: Option<&str>, label: &str, action: Action) {
    let q = &mut s.regions.queue;
    q.confirming = None;
    q.closing = None;
    if q.sent.get(id).is_some_and(|sent| sent.holds(at)) {
        return;
    }
    if act::send(&mut s.pending, &format!("{SENT}{id}"), action) {
        q.refused.remove(id);
        let (label, at) = (label.to_string(), at.map(str::to_string));
        let answered = false;
        q.sent.insert(
            id.into(),
            Sent {
                label,
                at,
                answered,
            },
        );
    }
}

fn reply(id: &str, label: &str) -> Action {
    Action::Reply {
        id: id.into(),
        text: String::new(),
        choice: Some(label.into()),
        files: Vec::new(),
    }
}

/// A steps card's Done and a user card's confirmed Close: the thread closed as the thread page closes it; the
/// deck closes a steps thread's ticket in the same write. One post in flight per card.
fn close(s: &mut State, id: &str) {
    let q = &mut s.regions.queue;
    q.closing = None;
    q.refused.remove(id);
    let close = Action::Close { id: id.into() };
    act::send(&mut s.pending, &format!("{SENT}{id}"), close);
}

/// A card's button as the page draws one: a hairline round its words, no fill.
pub(super) fn button(key: String, label: &str, ink: Color, dark: bool) -> El {
    theme::control(row(), dark)
        .key(key)
        .role("button")
        .label(label)
        .gap(space::s2)
        .py(space::s3)
        .px(space::s5)
        .border(1.0, theme::tokens(dark).rule)
        .child(text(label).font(type_::BODY).color(ink))
}

/// The page's confirm in place (`confirm.mjs`): what it asks, the button that says yes and a Cancel, each keyed
/// under `key`. Cancel, a press elsewhere, or Escape runs `off`.
pub(super) fn confirm(key: &str, ask: &str, yes: El, dark: bool, off: fn(&mut State)) -> El {
    let back = move |s: &mut State, tx: &mut rune::Tx| {
        tx.instant();
        off(s);
    };
    let no = button(
        format!("{key}-cancel"),
        "Cancel",
        theme::tokens(dark).text,
        dark,
    );
    theme::confirm_row(key, ask, yes.autofocus(), no.on_press_tx(back), dark).modal_tx(true, back)
}

/// A user thread's Close on its card (spec 13): it asks first, as the thread page's does, and says so
/// when that thread's reply box holds words or files not sent. `None` unless the view sent one.
pub fn card_close(c: &Card, dark: bool) -> Option<El> {
    let words = c.close.as_ref()?;
    let ink = theme::tokens(dark).text;
    let key = |part: &str| format!("card-{}-close{part}", c.id);
    let id = c.id.clone();
    if !c.closing {
        return Some(
            row().child(button(key(""), &words.label, ink, dark).on_press_tx(
                move |s: &mut State, tx: &mut rune::Tx| {
                    tx.instant();
                    s.regions.queue.closing = Some(id.clone());
                },
            )),
        );
    }
    let ask = if c.unsent {
        format!("{} {UNSENT}", words.ask)
    } else {
        words.ask.clone()
    };
    let yes = button(key("-yes"), &words.yes, ink, dark).on_press_tx(
        move |s: &mut State, tx: &mut rune::Tx| {
            tx.instant();
            close(s, &id);
        },
    );
    Some(confirm(&key("-confirm"), &ask, yes, dark, |s| {
        s.regions.queue.closing = None;
    }))
}

/// `runs` as one line that wraps: a title is a faint chip that opens its thread, `code` the mono face.
fn line_of(runs: &[Run], dark: bool) -> El {
    let t = theme::tokens(dark);
    let (mut said, mut spans, mut links) = (String::new(), Vec::new(), Vec::new());
    let mut chips = Vec::new();
    for run in runs {
        let from = said.len();
        said.push_str(&run.text);
        let at = from..said.len();
        if let Some(id) = &run.id {
            chips.push(at.clone());
            links.push(Link::new(at, id.as_str()));
        } else if run.code {
            spans.push(Span::new(at.start, at.end).mono().bg(t.rule, space::s2));
        }
    }
    for at in chips {
        spans.extend(chip(&said, at, t.text));
    }
    let line = rich(said, spans).font(type_::BODY).color(t.text);
    let line = links.into_iter().fold(line, El::link);
    theme::content(line, dark)
        .on_link(|s: &mut State, id: &str, _: &mut rune::Tx| open_thread(s, id))
}

/// deck.css's `.ref`: a title the deck places in a line, on a faint tint of the text's own colour.
/// The tint reaches `space::s2` past the title, over most of the space beside it, so that space is the mono
/// face's, wider by about as much: the page's padding pushes the words away instead.
pub(super) fn chip(said: &str, at: Range<usize>, ink: Color) -> Vec<Span> {
    let mut spans = vec![Span::new(at.start, at.end).bg(tint(ink), space::s2)];
    if said[..at.start].ends_with(' ') {
        spans.push(Span::new(at.start - 1, at.start).mono());
    }
    if said[at.end..].starts_with(' ') {
        spans.push(Span::new(at.end, at.end + 1).mono());
    }
    spans
}

/// The faint tint of a line's own ink, a quiet line's the fainter, as deck.css mixes `currentColor`.
fn tint(ink: Color) -> Color {
    ink.alpha(ink.a * theme::opacity::chip)
}

/// The kind line: who must act, whose run, what kind, how long ago, where its ticket stands, what is owed.
/// Its words are part of the way into the thread, a label, so they are not selectable; the run and the
/// ticket are presses of their own inside it.
fn kind_line(c: &Card, dark: bool) -> El {
    let t = theme::tokens(dark);
    let key = |part: &str| format!("card-{}-{part}", c.id);
    let caps = type_::spaced(type_::BODY);
    let said = |words: &str, ink: Color| {
        text(words)
            .font(caps)
            .text_case(TextCase::Uppercase)
            .color(ink)
    };
    let quiet = |words: &str| said(words, t.quiet);

    let mut parts = vec![said(&c.state, tone(&t, &c.tone)).key(key("state"))];
    if let Some(tab) = &c.tab {
        let name = rich(
            tab.code.as_str(),
            vec![Span::new(0, tab.code.len()).bold().underline(t.quiet)],
        )
        .font(caps)
        .text_case(TextCase::Uppercase)
        .color(t.quiet);
        let run = tab.run.clone();
        parts.push(
            theme::control(row(), dark)
                .key(key("run"))
                .role("link")
                .label(tab.code.as_str())
                .child(name)
                .on_press(move |s: &mut State| tabs::select(s, Some(run.clone()))),
        );
    }
    let mut kind = row()
        .gap(space::s3)
        .center_y()
        .child(quiet(&c.kind).key(key("kind")));
    if let Some(badge) = &c.badge {
        kind = kind.child(
            row()
                .key(key("badge"))
                .px(space::s2)
                .border(1.0, t.accent.red)
                .radius(theme::radius::button)
                .child(
                    text(badge)
                        .font(type_::CAPTION)
                        .text_case(TextCase::Uppercase)
                        .color(t.accent.red),
                ),
        );
    }
    parts.push(kind);
    if let Some(at) = &c.at {
        parts.push(
            quiet(&ago(at, SystemTime::now()))
                .font(caps.mono())
                .key(key("at"))
                .help(at.as_str()),
        );
    }
    if let Some(ticket) = &c.standing {
        let id = ticket.id.clone();
        let title = theme::control(row(), dark)
            .key(key("ticket"))
            .role("link")
            .label(ticket.title.as_str())
            .min_w(space::s0)
            .px(space::s2)
            .fill(tint(t.quiet))
            .child(quiet(&ticket.title).wrap())
            .on_press(move |s: &mut State| open_thread(s, &id));
        parts.push(
            row()
                .gap(space::s3)
                .center_y()
                .child(title)
                .child(quiet(&ticket.words).key(key("standing"))),
        );
    }
    parts.extend(c.owed.iter().map(|owed| quiet(owed)));

    // The dot goes with the part after it, so a line that wraps never ends in one.
    let mut line = row().gaps(space::s2, space::s3).flex_wrap().center_y();
    for (i, part) in parts.into_iter().enumerate() {
        line = line.child(match i {
            0 => part,
            _ => row()
                .gap(space::s3)
                .center_y()
                .child(quiet("·"))
                .child(part),
        });
    }
    line
}

/// The row of answers, then the way to the reply box; asking, the confirm step alone stands in its place.
fn answers(c: &Card, dark: bool) -> Option<El> {
    if c.options.is_empty() && c.dismiss.is_none() && c.reply.is_none() {
        return None;
    }
    let t = theme::tokens(dark);
    let key = |part: &str| format!("card-{}-{part}", c.id);
    let held = c.sent.is_some();
    let asking = c
        .options
        .iter()
        .find(|opt| !held && opt.confirm && c.confirming.as_deref() == Some(opt.label.as_str()));
    if let Some(opt) = asking {
        let (id, at, label) = (c.id.clone(), c.at.clone(), opt.label.clone());
        let yes = button(key("yes"), &opt.yes, t.text, dark).on_press_tx(
            move |s: &mut State, tx: &mut rune::Tx| {
                tx.instant();
                press(s, &id, at.as_deref(), &label, reply(&id, &label));
            },
        );
        return Some(confirm(&key("confirm"), &opt.ask, yes, dark, |s| {
            s.regions.queue.confirming = None;
        }));
    }

    let quiet = |words: &str| text(words).font(type_::BODY).color(t.quiet);
    // A button as pressed or spent: this window's own press first, then what the view remembers.
    let answer = |part: String, label: &str, sent: bool, spent: bool, faint: bool| {
        let sent = match &c.sent {
            Some(mine) => mine == label,
            None => sent,
        };
        let spent = held || spent;
        let ink = if !sent && (spent || faint) {
            t.quiet
        } else {
            t.text
        };
        let button = button(part, label, ink, dark).disabled(spent);
        (button, sent, spent)
    };
    let marked = |button: El, sent: bool| match (&c.sent_mark, sent) {
        (Some(mark), true) => button
            .fill(t.text.alpha(theme::opacity::picked))
            .child(quiet(mark)),
        _ => button,
    };

    let mut line = row().gap(space::s3).flex_wrap().center_y();
    // What answers nothing stands last, as inside the thread, each keeping the view's index in its key.
    let mut order: Vec<usize> = (0..c.options.len()).collect();
    order.sort_by_key(|&i| c.options[i].quiet);
    for i in order {
        let opt = &c.options[i];
        let part = key(&format!("opt-{i}"));
        let (mut button, sent, spent) =
            answer(part.clone(), &opt.label, opt.sent, opt.locked, opt.quiet);
        if let Some(mark) = &opt.mark {
            button = button.child(quiet(mark).key(format!("{part}-recommended")));
        }
        if opt.dashed {
            button = button.border_dash(space::s2, space::s2);
        }
        if !spent {
            let (id, at, label) = (c.id.clone(), c.at.clone(), opt.label.clone());
            let asks = opt.confirm;
            // Instant: the press is shown in the frame it lands in, not eased toward (spec 5).
            button = button.on_press_tx(move |s: &mut State, tx: &mut rune::Tx| {
                tx.instant();
                if asks {
                    s.regions.queue.confirming = Some((id.clone(), label.clone()));
                } else {
                    press(s, &id, at.as_deref(), &label, reply(&id, &label));
                }
            });
        }
        line = line.child(marked(button, sent));
    }
    if let Some(label) = &c.dismiss {
        let (mut button, sent, spent) = answer(key("dismiss"), label, false, false, false);
        if !spent {
            let (id, at, label) = (c.id.clone(), c.at.clone(), label.clone());
            button = button.on_press_tx(move |s: &mut State, tx: &mut rune::Tx| {
                tx.instant();
                let dismiss = Action::DismissItem { id: id.clone() };
                press(s, &id, at.as_deref(), &label, dismiss);
            });
        }
        line = line.child(marked(button, sent));
    }
    // It answers nothing, so it stays live once the row is spent. A thread opens at its end, which is the
    // reply box.
    if let Some(label) = &c.reply {
        let id = c.id.clone();
        line = line.child(
            theme::control(row(), dark)
                .key(key("reply"))
                .role("link")
                .label(label.as_str())
                .padding(space::s2)
                .child(
                    rich(
                        label.as_str(),
                        vec![Span::new(0, label.len()).underline(t.quiet)],
                    )
                    .font(type_::BODY)
                    .color(t.quiet),
                )
                .on_press(move |s: &mut State| open_thread(s, &id)),
        );
    }
    Some(line)
}

/// One card, reused by the history region (S18), its parts in the page's order (`render-cards.mjs`
/// `renderCard`): a stripe in the ticket's colour, and what the card says beside it.
pub fn card(c: &Card, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let t = theme::tokens(dark);
    let key = |part: &str| format!("card-{}-{part}", c.id);
    let ink = if c.settled { t.quiet } else { t.text };
    let mut spans = vec![Span::new(0, c.title.len()).underline(ink)];
    let set_off = c
        .set_off
        .as_ref()
        .and_then(|name| Some((c.title.rfind(name.as_str())?, name.len())));
    if let Some((from, len)) = set_off {
        spans.extend(chip(&c.title, from..from + len, ink));
    }
    // The way into the thread: the title and the kind line above it, one target under one hover
    // (the walkthrough of 2026-11-21; the page's link is the title alone).
    let to = c.id.clone();
    let open = theme::control(col(), dark)
        .key(key("title"))
        .label(c.title.as_str())
        .role("link")
        // The page's gap over a title, 0.35rem, where a rem is the title's own size (A7).
        .gap(type_::TITLE.size * 0.35)
        // The tint reaches a step past the words, and the margin takes the step back, so the words
        // stay level with the excerpt (the walkthrough of 2026-11-21).
        .py(space::s2)
        .px(space::s3)
        .my(-space::s2)
        .mx(-space::s3)
        .child(kind_line(c, dark))
        .child(
            rich(c.title.as_str(), spans)
                .key(key("name"))
                .font(type_::TITLE)
                .color(ink),
        )
        .on_press(move |s: &mut State| open_thread(s, &to));
    let mut body = col()
        .grow(1.0)
        .min_w(space::s0)
        // The page's gaps (A7): 28 px over and under the card, its answers a step further from the body.
        .py(space::s6 + space::s2)
        .pl(space::s5)
        .gap(space::s4)
        .child(open);
    if !c.chain_note.is_empty() {
        body = body.child(line_of(&c.chain_note, dark).key(key("chain")));
    }
    if let Some(note) = &c.note {
        let note = text(note)
            .key(key("note"))
            .font(type_::CAPTION)
            .color(t.quiet)
            .wrap();
        body = body.child(theme::content(note, dark));
    }
    if !c.excerpt.is_empty() {
        // The view has cut the preview; it is drawn as the page renders it, markdown (L8).
        body = body.child(theme::markdown_preview(&c.excerpt, dark).key(key("excerpt")));
    }
    if let Some(more) = &c.more {
        body = body.child(text(more).key(key("more")).font(type_::BODY).color(t.quiet));
    }
    for (i, line) in c.asked.iter().enumerate() {
        body = body.child(line_of(line, dark).key(key(&format!("asked-{i}"))));
    }
    if let Some(answers) = answers(c, dark) {
        body = body.child(answers.mt(space::s2));
    }
    if let Some(close) = card_close(c, dark) {
        body = body.child(close.mt(space::s2));
    }
    if let Some(label) = &c.done_label {
        let id = c.id.clone();
        let done = button(key("done"), label, t.text, dark);
        body = body.child(
            row()
                .mt(space::s2)
                .child(done.on_press(move |s: &mut State| close(s, &id))),
        );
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
    // A settled card's stripe is the rule's grey, whatever its ticket's colour.
    let stripe = match c.accent.as_str() {
        "green" | "yellow" | "red" | "blue" if !c.settled => accent(&t, &c.accent),
        _ => t.rule,
    };
    let width = if c.settled {
        size::ribbon_settled
    } else {
        size::ribbon
    };
    row()
        .key(format!("card-{}", c.id))
        .role("article")
        .w_full()
        .transition(arrive)
        .child(col().w(width).h_full().fill(stripe))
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
                let age = |at: &String| ago(at, SystemTime::now());
                let time = text(l.since.as_ref().map(age).unwrap_or_default())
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

/// A fold's heading as the page draws one: `words` in capitals and `count` after them, quiet while it is shut.
pub(super) fn fold_head(
    key: &str,
    words: &str,
    count: Option<usize>,
    open: bool,
    dark: bool,
) -> El {
    let t = theme::tokens(dark);
    let ink = if open { t.text } else { t.quiet };
    let caps = type_::spaced(type_::BODY);
    // The pane header's chevron (layout.rs), turned to point right while the fold is shut: the font has no
    // `▸`, which drew as a missing-glyph box in the walkthrough look.
    let turn = if open { 0.0 } else { -FRAC_PI_2 };
    let head = theme::control(row(), dark)
        .key(key)
        .role("button")
        .label(count.map_or_else(|| words.to_string(), |n| format!("{words} {n}")))
        .gap(space::s3)
        .py(space::s4)
        .self_start()
        .center_y()
        .child(
            icon(&glyphs::CHEVRON_DOWN, space::s4)
                .key(format!("{key}-arrow"))
                .rotate(turn)
                .color(ink),
        )
        .child(
            text(words)
                .key(format!("{key}-summary"))
                .font(caps)
                .text_case(TextCase::Uppercase)
                .color(ink),
        );
    match count {
        Some(n) => head.child(text("·").font(caps).color(t.quiet)).child(
            text(n.to_string())
                .font(type_::spaced(type_::HEADER))
                .color(t.quiet),
        ),
        None => head,
    }
}

pub fn draw(v: &serde_json::Value, local: &Local, drafts: &Drafts, cx: &mut Cx<State>) -> El {
    // A region the view cannot be read as draws empty rather than taking the window down.
    let queue = Queue::deserialize(v).unwrap_or_default();
    let dark = cx.system_dark();
    let (t, ui) = (theme::tokens(dark), tok::theme(dark));
    let mut region = col().key("queue").w_full().gap(space::between);
    // No gap: each stripe runs from hairline to hairline, as deck.css's `article` draws it, the first
    // from the rule under the tabs or from the note that its session has ended.
    let mut cards = col().w_full();
    if let Some(ended) = &queue.ended {
        let note = text(ended).font(type_::BODY).color(t.quiet).wrap();
        cards = cards.child(theme::content(note, dark).mt(space::s6 + space::s2));
    }
    let drawn = |cards: El, c: &Card, cx: &mut Cx<State>| {
        cards
            .child(card(&c.in_window(local, drafts), cx))
            .child(theme::separator(dark))
    };
    for c in &queue.cards {
        cards = drawn(cards, c, cx);
    }
    // The fold under the cards (spec 15; render-pages.mjs `renderQueue`'s `<details class="fold">`): shut
    // and counted in the view's words, its cards drawn once its summary is pressed.
    if let Some(summary) = &queue.fold_summary {
        cards = cards.child(
            fold_head("queue-fold", summary, None, local.fold_open, dark).on_press(
                |s: &mut State| {
                    let q = &mut s.regions.queue;
                    q.fold_open = !q.fold_open;
                },
            ),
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
        let none = theme::empty("Nothing is waiting on you.", "queue-none", dark);
        region = region.child(none.mt(space::s8));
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
