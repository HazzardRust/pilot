//! The queue's cards and state lines as `deck/view/queue.mjs` resolved them: every word drawn is the view's,
//! never a kind matched here (L2, spec 11).

use std::collections::{BTreeMap, BTreeSet};
use std::f32::consts::FRAC_PI_2;
use std::ops::Range;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::theme::type_;
use rune::tok;
use rune::{Color, Cx, El, Link, Span, SpringPair, Transition, Tx, col, icon, rich, row, text};
use rune_kit::glyphs;
use serde::Deserialize;

use crate::act::{self, Action};
use crate::app::State;
use crate::regions::notifications::open_thread;
use crate::regions::reply::Drafts;
use crate::regions::{tabs, tickets};
use crate::theme::{self, Tokens, motion, size, space};

/// The `act::send` key a card's reply goes under, before the card's id.
const SENT: &str = "reply-card-";

/// The queue's window state; `confirming` is (card id, label).
#[derive(Debug, Default)]
pub struct Local {
    pub sent: BTreeMap<String, String>,
    /// The cards in `sent` whose answer the deck has taken: the next view draws its own lock for
    /// them, so `new_view` lets the window's go.
    pub taken: BTreeSet<String>,
    pub refused: BTreeMap<String, String>,
    pub confirming: Option<(String, String)>,
    /// The fold under the cards, shut until its summary is pressed (spec 15); this window's only.
    pub fold_open: bool,
    /// The card whose Close is asking, as the thread page's Close does before it posts.
    pub closing: Option<String>,
}

const TEACH_ME: &str = "Teach me";
const UNSENT: &str = "Your unsent reply will be dropped.";

/// A card's answered press: a refusal puts its words on the card and its options back.
pub fn answered(q: &mut Local, key: &str, refused: Option<String>) {
    let Some(id) = key.strip_prefix(SENT) else {
        return;
    };
    match refused {
        Some(reason) => {
            q.sent.remove(id);
            q.refused.insert(id.into(), reason);
        }
        None => {
            q.taken.insert(id.into());
        }
    }
}

/// A view landed: a card whose answer the deck has taken is drawn from the view alone, so it takes a
/// press again once the pilot has replied (the page's `reply.mjs` lets go of a remembered press).
pub fn new_view(q: &mut Local) {
    for id in std::mem::take(&mut q.taken) {
        q.sent.remove(&id);
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct TabRef {
    pub code: String,
    pub href: String,
    /// The repository a press on the name goes to the tab of; `None` from a view older than it.
    pub run: Option<String>,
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
    /// An answer already stored holds the row: it takes no press.
    pub locked: bool,
    /// That answer is this option.
    pub sent: bool,
}

/// The words of a user thread's Close: its label, its question and its Confirm.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct CloseWords {
    pub label: String,
    pub ask: String,
    pub yes: String,
}

/// A run of an `asked` line; one with an `id` is the way into that thread.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Run {
    pub text: String,
    pub id: Option<String>,
}

/// One card as the view sends it; `sent`, `refused` and `confirming` are this window's, set from `Local`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Card {
    pub id: String,
    pub title: String,
    pub accent: String,
    pub state: String,
    pub tone: String,
    pub kind: String,
    /// A blocking question's badge, beside its kind.
    pub blocking: Option<String>,
    pub at: Option<String>,
    /// The ticket line, `<ticket title> <standing>`, on every card that belongs to a ticket (A2).
    pub ticket: Option<String>,
    /// The part of the ticket line that is the ticket's title, a press on which opens `ticket_id`.
    pub ticket_ref: Option<String>,
    pub ticket_id: Option<String>,
    /// A landed ticket's closing report is still owed.
    pub report_owed: Option<String>,
    /// The part of the title the page sets off: the ticket a chain hand-off starts.
    pub title_ref: Option<String>,
    /// A closed thread's card, drawn a step back from the queue.
    pub settled: bool,
    /// A chain hand-off's own line, markdown.
    pub chain_note: Option<String>,
    pub type_note: Option<String>,
    pub excerpt: String,
    /// The mark under an excerpt that was cut.
    pub more: Option<String>,
    /// What a gate waits on and what it skipped, a line each.
    pub asked: Vec<Vec<Run>>,
    pub tab: Option<TabRef>,
    pub options: Vec<Opt>,
    /// The labels in `options` drawn dashed, and those drawn quiet: the deck's own offers.
    pub dashed: Vec<String>,
    pub quiet: Vec<String>,
    pub recommended_mark: String,
    /// What the pressed option says after its label.
    pub sent_mark: String,
    /// An unknown kind's Dismiss, and the way into the reply box, by their labels.
    pub dismiss: Option<String>,
    pub reply: Option<String>,
    /// An open steps thread: the card draws a Done that closes it and its ticket.
    pub done: bool,
    pub done_label: String,
    /// The same open steps thread's count of steps still owed, on its kind line.
    pub steps_owed: Option<String>,
    /// An open user thread: the card draws a Close that asks first (spec 13).
    pub closable: bool,
    pub close: CloseWords,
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
        "blue" => t.accent.blue,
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

/// A card sends once, shown sent at once; its answer comes back through `answered`.
fn press(s: &mut State, id: &str, label: &str, action: Action) {
    let q = &mut s.regions.queue;
    q.confirming = None;
    q.closing = None;
    if q.sent.contains_key(id) {
        return;
    }
    q.refused.remove(id);
    q.taken.remove(id);
    q.sent.insert(id.into(), label.into());
    act::send(&mut s.pending, &format!("{SENT}{id}"), action);
}

/// An option's press: the whole reply.
fn choose(id: &str, label: &str) -> Action {
    Action::Reply {
        id: id.into(),
        text: String::new(),
        choice: Some(label.into()),
        files: Vec::new(),
    }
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

/// A card's button: the page's, a hairline round its label and no fill.
fn face(key: String, label: &str, ink: Color, dark: bool) -> El {
    theme::control(row(), dark)
        .key(key)
        .role("button")
        .label(label)
        .px(space::s5)
        .py(space::s3)
        .border(1.0, theme::tokens(dark).rule)
        .child(text(label).font(type_::CAPTION).color(ink))
}

/// `words` with each `(range, id)` set off as the page's `.ref` chip, a press on one opening that
/// thread; a chip with no id is only set off. The caller gives the font, the ink and the key.
fn chipped(words: String, refs: Vec<(Range<usize>, Option<String>)>, dark: bool) -> El {
    let tint = theme::roles(dark).hover;
    let mut spans = Vec::new();
    for (at, _) in &refs {
        spans.push(Span::new(at.start, at.end).bg(tint, theme::radius::chip));
        // The chip's tint reaches into the space after it, so that space is the mono's wider one.
        if words[at.end..].starts_with(' ') {
            spans.push(Span::new(at.end, at.end + 1).mono());
        }
    }
    let line = rich(words, spans).wrap();
    refs.into_iter()
        .filter_map(|(at, id)| Some(Link::new(at, id?)))
        .fold(line, El::link)
        .on_link(|s: &mut State, id: &str, _: &mut Tx| open_thread(s, id))
}

/// A user thread's Close on its card (spec 13): it asks first, as the thread page's does, and says so
/// when that thread's reply box holds words or files not sent. `None` unless the view marked the card closable.
pub fn card_close(c: &Card, drafts: &Drafts, dark: bool) -> Option<El> {
    if !c.closable {
        return None;
    }
    let ui = tok::theme(dark);
    let key = |part: &str| format!("card-{}-{part}", c.id);
    let button = |part: &str, label: &str| face(key(part), label, ui.text, dark);
    let id = c.id.clone();
    if !c.closing {
        return Some(row().child(button("close", &c.close.label).on_press_tx(
            move |s: &mut State, tx: &mut Tx| {
                tx.instant();
                s.regions.queue.closing = Some(id.clone());
            },
        )));
    }
    let ask = if drafts.holds(&c.id) {
        format!("{} {UNSENT}", c.close.ask)
    } else {
        c.close.ask.clone()
    };
    let yes = button("close-yes", &c.close.yes).autofocus().on_press_tx(
        move |s: &mut State, tx: &mut Tx| {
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
                    .color(ui.text)
                    .wrap(),
            )
            .child(yes)
            .modal_tx(true, |s: &mut State, tx: &mut Tx| {
                tx.instant();
                s.regions.queue.closing = None;
            }),
    )
}

/// One card as the view sent it, with none of this window's presses on it.
pub fn card(c: &Card, cx: &mut Cx<State>) -> El {
    card_with(c, &Drafts::default(), cx)
}

/// One card with what this window has pressed on it, as the queue and the history region draw it.
pub(super) fn card_in(c: &Card, local: &Local, drafts: &Drafts, cx: &mut Cx<State>) -> El {
    let mut c = c.clone();
    c.sent = local.sent.get(&c.id).cloned();
    c.refused = local.refused.get(&c.id).cloned();
    c.confirming = local
        .confirming
        .as_ref()
        .filter(|(id, _)| *id == c.id)
        .map(|(_, label)| label.clone());
    c.closing = local.closing.as_deref() == Some(c.id.as_str());
    card_with(&c, drafts, cx)
}

/// The kind line: the page's parts in the page's order, a middle dot apart. Each part but the first
/// carries its dot, so a line too long for the card wraps between parts.
fn kind_line(c: &Card, dark: bool) -> El {
    let t = theme::tokens(dark);
    let key = |part: &str| format!("card-{}-{part}", c.id);
    // Part of the way into the thread, a label, so it is not selectable.
    let said = |words: &str, ink: Color| text(words).font(type_::CAPTION).color(ink);
    let mut parts: Vec<El> = Vec::new();
    if let Some(tab) = &c.tab {
        let mut name = rich(
            tab.code.as_str(),
            vec![Span::new(0, tab.code.len()).underline(t.quiet)],
        )
        .key(key("tab"))
        .font(type_::CAPTION)
        .color(t.quiet);
        if let Some(run) = tab.run.clone() {
            name = theme::control(name, dark)
                .role("link")
                .on_press(move |s: &mut State| tabs::select(s, Some(run.clone())));
        }
        parts.push(name);
    }
    let kind = said(&c.kind, t.quiet);
    parts.push(match &c.blocking {
        Some(label) => row()
            .gap(space::within)
            .child(kind)
            .child(tickets::badge(label, dark).key(key("blocking"))),
        None => kind,
    });
    // A time is in the mono, as every other in the window (DESIGN.md section 6).
    let when =
        said(&since(c.at.as_deref(), SystemTime::now()), t.quiet).font(type_::CAPTION.mono());
    parts.push(match &c.at {
        Some(at) => when.help(at.as_str()),
        None => when,
    });
    if let Some(ticket) = &c.ticket {
        let named = c.ticket_ref.as_deref().filter(|r| ticket.starts_with(r));
        let refs = named.map(|r| (0..r.len(), c.ticket_id.clone()));
        parts.push(
            chipped(ticket.clone(), refs.into_iter().collect(), dark)
                .key(key("ticket"))
                .font(type_::CAPTION)
                .color(t.quiet),
        );
    }
    for (part, words) in [("report-owed", &c.report_owed), ("owed", &c.steps_owed)] {
        if let Some(words) = words {
            parts.push(said(words, t.quiet).key(key(part)));
        }
    }
    let first = said(&c.state, tone(&t, &c.tone)).key(key("state"));
    parts.into_iter().fold(
        row().gap(space::s2).flex_wrap().child(first),
        |line, part| {
            line.child(
                row()
                    .shrink()
                    .gap(space::s2)
                    .child(said("·", t.quiet))
                    .child(part.shrink()),
            )
        },
    )
}

fn card_with(c: &Card, drafts: &Drafts, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let (t, ui) = (theme::tokens(dark), tok::theme(dark));
    let key = |part: &str| format!("card-{}-{part}", c.id);
    // The way into the thread: the title and the kind line above it, one target under one hover
    // (the walkthrough of 2026-11-21; the page's link is the title alone). The tab's name and the
    // ticket's title in that line are links of their own, as on the page.
    let to = c.id.clone();
    let named = c.title_ref.as_deref().and_then(|r| {
        let at = c.title.rfind(r)?;
        Some((at..at + r.len(), None))
    });
    let title_ink = if c.settled { t.quiet } else { ui.text };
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
        .child(kind_line(c, dark))
        .child(
            chipped(c.title.clone(), named.into_iter().collect(), dark)
                .font(type_::HEADER)
                .color(title_ink),
        )
        .on_press(move |s: &mut State| open_thread(s, &to));
    let mut body = col().grow(1.0).py(space::s6).gap(space::s4).child(open);
    if let Some(note) = &c.chain_note {
        body = body.child(theme::markdown(note.as_str(), dark).key(key("chain-note")));
    }
    if let Some(note) = &c.type_note {
        body = body.child(theme::content(
            text(note)
                .key(key("type-note"))
                .font(type_::CAPTION)
                .color(t.quiet)
                .wrap(),
            dark,
        ));
    }
    if !c.excerpt.is_empty() {
        // The view has cut the preview; it is drawn as the page renders it, markdown (L8).
        let excerpt = theme::markdown_excerpt(&c.excerpt, dark).key(key("excerpt"));
        body = body.child(
            col().child(excerpt).children(
                c.more
                    .as_ref()
                    .map(|more| text(more).key(key("more")).font(type_::BODY).color(t.quiet)),
            ),
        );
    }
    for (i, line) in c.asked.iter().enumerate() {
        let (mut words, mut refs) = (String::new(), Vec::new());
        for run in line {
            let from = words.len();
            words.push_str(&run.text);
            if run.id.is_some() {
                refs.push((from..words.len(), run.id.clone()));
            }
        }
        body = body.child(theme::content(
            chipped(words, refs, dark)
                .key(key(&format!("asked-{i}")))
                .font(type_::BODY)
                .color(ui.text),
            dark,
        ));
    }
    // An option or Dismiss: lit and marked when it is the answer sent, quiet when the row is spent.
    let button = |part: &str, label: &str, sent: bool, locked: bool| {
        let own = |labels: &[String]| labels.iter().any(|l| l == label);
        let ink = match (sent, locked || own(&c.quiet)) {
            (true, _) => theme::pressed_ink(dark),
            (false, true) => t.quiet,
            (false, false) => ui.text,
        };
        let mut one = face(key(part), label, ink, dark).disabled(locked);
        if sent {
            one = one.fill(t.state.pilot).gap(space::within).child(
                text(&c.sent_mark)
                    .key(key(&format!("{part}-sent")))
                    .font(type_::CAPTION)
                    .color(ink),
            );
        }
        if own(&c.dashed) {
            one = one.border_dash(space::s2, space::s2);
        }
        one
    };
    let spent = c.sent.is_some();
    let asking = c.options.iter().find(|opt| {
        !spent && !opt.locked && opt.confirm && c.confirming.as_deref() == Some(opt.label.as_str())
    });
    if let Some(opt) = asking {
        // The page's confirm in place (`confirm.mjs`): a press elsewhere, or Escape, backs out.
        let (id, label) = (c.id.clone(), opt.label.clone());
        let yes = face(key("yes"), &opt.yes, ui.text, dark)
            .autofocus()
            .on_press_tx(move |s: &mut State, tx: &mut Tx| {
                tx.instant();
                press(s, &id, &label, choose(&id, &label));
            });
        body = body.child(
            row()
                .key(key("confirm"))
                .gap(space::within)
                .items_center()
                .child(
                    text(&opt.ask)
                        .key(key("sure"))
                        .font(type_::CAPTION)
                        .color(ui.text)
                        .wrap(),
                )
                .child(yes)
                .modal_tx(true, |s: &mut State, tx: &mut Tx| {
                    tx.instant();
                    s.regions.queue.confirming = None;
                }),
        );
    } else if !c.options.is_empty() || c.dismiss.is_some() || c.reply.is_some() {
        let mut choices = row().gap(space::within).flex_wrap().items_center();
        for (i, opt) in drawn_order(c).into_iter().map(|i| (i, &c.options[i])) {
            // This window's press, until the deck has it; then the answer the view says is stored.
            let sent = c
                .sent
                .as_ref()
                .map_or(opt.sent, |label| *label == opt.label);
            let locked = spent || opt.locked;
            let part = format!("opt-{i}");
            let mut one = button(&part, &opt.label, sent, locked);
            if opt.recommended {
                let ink = if sent {
                    theme::pressed_ink(dark)
                } else {
                    t.quiet
                };
                one = one.gap(space::within).child(
                    text(&c.recommended_mark)
                        .key(key(&format!("{part}-recommended")))
                        .font(type_::CAPTION)
                        .color(ink),
                );
            }
            if !locked {
                let (id, label, confirm) = (c.id.clone(), opt.label.clone(), opt.confirm);
                // Instant: the press is shown in the frame it lands in, not eased toward (spec 5).
                one = one.on_press_tx(move |s: &mut State, tx: &mut Tx| {
                    tx.instant();
                    if confirm {
                        s.regions.queue.confirming = Some((id.clone(), label.clone()));
                    } else {
                        press(s, &id, &label, choose(&id, &label));
                    }
                });
            }
            choices = choices.child(one);
        }
        if let Some(label) = &c.dismiss {
            let mut one = button("dismiss", label, spent, spent);
            if !spent {
                let (id, label) = (c.id.clone(), label.clone());
                one = one.on_press_tx(move |s: &mut State, tx: &mut Tx| {
                    tx.instant();
                    press(s, &id, &label, Action::DismissItem { id: id.clone() });
                });
            }
            choices = choices.child(one);
        }
        // The page's quiet link to the reply box, live after the row is spent: a thread opens at its foot,
        // where its box is.
        if let Some(label) = &c.reply {
            let id = c.id.clone();
            choices = choices.child(
                theme::control(row(), dark)
                    .key(key("reply"))
                    .role("link")
                    .label(label.as_str())
                    .padding(space::pad)
                    .child(
                        rich(
                            label.as_str(),
                            vec![Span::new(0, label.len()).underline(t.quiet)],
                        )
                        .font(type_::CAPTION)
                        .color(t.quiet),
                    )
                    .on_press(move |s: &mut State| open_thread(s, &id)),
            );
        }
        body = body.child(choices);
    }
    if c.done {
        let id = c.id.clone();
        let press = face(key("done"), &c.done_label, ui.text, dark)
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
    // deck.css's `article`: no fill, its accent down the left, the rule's grey when it has none of its own.
    let stripe = match c.accent.as_str() {
        _ if c.settled => t.rule,
        "" | "plain" => t.rule,
        name => accent(&t, name),
    };
    let arrive = Transition::offset(0.0, space::s3)
        .combined(Transition::opacity())
        .springs(SpringPair::new(motion::card, motion::card));
    row()
        .key(format!("card-{}", c.id))
        .role("article")
        .w_full()
        .gap(space::s4)
        .radius(theme::radius::button)
        .transition(arrive)
        .child(col().w(size::ribbon).h_full().fill(stripe))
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
    // deck.css's `article`: a hairline under each, its padding the only room between them.
    let mut cards = col().w_full();
    let drawn = |cards: El, c: &Card, cx: &mut Cx<State>| {
        cards
            .child(card_in(c, local, drafts, cx))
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
                .mt(space::pad)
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
