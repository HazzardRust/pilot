//! A thread read whole (spec 2): its kind line, its nav (‹ code › X/N), title, type note, body,
//! messages and resolution, every word as `deck/view/thread.mjs` resolved it (L2). Bodies and
//! messages are markdown drawn by rune-kit (L8). The back arrow, Escape or ← leaves it as the HTML
//! deck's arrow does.

use crate::theme::type_;
use rune::tok;
use rune::{Color, Cx, El, Key, col, el, row, text};
use serde::Deserialize;

use crate::act::{self, Action};
use crate::app::{self, State, go};
use crate::client::Query;
use crate::regions::media::{Descriptor, MediaCache, media_el};
use crate::regions::queue::ago;
use crate::regions::reply;
use crate::regions::run_card::{self, RunCard, run_card};
use crate::theme::{self, space};
use std::time::SystemTime;

/// A message's left rule and its dashes: a stroke's width, not a spacing (so off the 4 grid, like the graph's).
pub(super) const RULE: f32 = 2.0;
/// The least a cut deck name keeps, the width of eight mono letters, so a shorter one is never cut: as
/// the tab strip keeps (`tabs.rs` `KEPT_CH`).
const CODE_MIN: f32 = 64.0;
/// The least a cut state, time or kind keeps, its "…", so the line still says there is one.
const CUT_MIN: f32 = 12.0;

/// How many messages the thread's view lists: a Reply sent now lands as a `you` message past them.
pub fn listed(v: Option<&serde_json::Value>) -> usize {
    v.and_then(|v| Thread::deserialize(v).ok())
        .map_or(0, |th| th.messages.len())
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KindLine {
    accent: String,
    state: String,
    tone: String,
    kind: String,
    at: String,
    standing: Option<String>,
    owner: String,
}

#[derive(Debug, Deserialize)]
struct Step {
    id: String,
    /// The page's words for the arrow there, on hover and to a screen reader; an older view sends none.
    name: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct Nav {
    prev: Option<Step>,
    code: Option<String>,
    run: Option<String>,
    next: Option<Step>,
    position: Option<String>,
}

/// Who has taken a user's reply and when, and who it was then passed to, as raw data (`seenOf` in
/// `deck/view/thread.mjs`, L3): Rune words it.
#[derive(Debug, Clone, Deserialize)]
pub struct Seen {
    pub by: Vec<String>,
    pub at: String,
    #[serde(default)]
    pub passed: Vec<String>,
}

/// The receipt under a delivered reply, as the HTML deck words it: "Seen by pilot · 4m", "Seen by qa and pilot" for a
/// reply two kinds took, or "Seen by pilot, passed to qa, then pilot", which has no time.
pub fn seen_line(seen: &Seen, now: SystemTime, dark: bool) -> El {
    let by = seen.by.join(" and ");
    let words = match seen.by.len() {
        _ if !seen.passed.is_empty() => {
            format!("Seen by {by}, passed to {}", seen.passed.join(", then "))
        }
        1 => format!("Seen by {by} · {}", ago(&seen.at, now)),
        _ => format!("Seen by {by}"),
    };
    let line = theme::content(
        text(words)
            .key("seen")
            .font(type_::CAPTION)
            .color(theme::tokens(dark).quiet)
            .wrap(),
        dark,
    );
    if seen.passed.is_empty() {
        line.help(seen.at.as_str())
    } else {
        line
    }
}

/// One row of a gate's evidence: `text` is markdown, or the plain words of `link`.
#[derive(Debug, Deserialize)]
struct Evidence {
    label: String,
    text: String,
    link: Option<String>,
}

/// An open question a gate's Sign off waits on.
#[derive(Debug, Deserialize)]
struct Waiting {
    id: String,
    title: String,
    standing: String,
}

/// A step the deck skipped on a gate2's ticket.
#[derive(Debug, Deserialize)]
struct Skipped {
    id: String,
    command: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Message {
    by: String,
    at: Option<String>,
    text: String,
    #[serde(default)]
    seen: Option<Seen>,
    /// When the pilot had already acknowledged the hand-off this reply says failed.
    picked_up_at: Option<String>,
    /// The message's files as S1's descriptors (deck-media S6), each parsed alone by `media_el`'s caller,
    /// so one the window cannot read never stops the thread drawing.
    #[serde(default)]
    files: Vec<serde_json::Value>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Thread {
    title: String,
    kind_line: KindLine,
    nav: Nav,
    type_note: Option<String>,
    /// Who wrote the body; an older view names no one (E7), nor sends any field below that is not its own.
    author: Option<String>,
    chain_note: Option<String>,
    teaches: Option<String>,
    #[serde(default)]
    evidence: Vec<Evidence>,
    #[serde(default)]
    waits_on: Vec<Waiting>,
    #[serde(default)]
    skipped: Vec<Skipped>,
    closed_at: Option<String>,
    #[serde(default)]
    archived: bool,
    body: String,
    /// The post's own files (an agent's `deck_post`), as a message's are: S1's descriptors, parsed alone.
    #[serde(default)]
    files: Vec<serde_json::Value>,
    #[serde(default)]
    messages: Vec<Message>,
    resolution: Option<String>,
    steps: Option<Steps>,
    /// A Run card's command (run-from-deck S5), parsed alone so one this Rune cannot read never stops the thread.
    run: Option<serde_json::Value>,
    walkthrough: Option<Walkthrough>,
}

/// A walkthrough's where and who and its whole step list, as `threadView` sends it (spec 6, L5).
#[derive(Debug, Deserialize)]
struct Walkthrough {
    url: Option<String>,
    login: Option<String>,
    dir: Option<String>,
    /// `<shell> · <dir>`, worded by the view; drawn before each step `commands` marks (S7).
    #[serde(rename = "where")]
    runs_in: Option<String>,
    #[serde(default)]
    steps: Vec<String>,
    /// The page folds this list under `All N steps` (QA's).
    #[serde(default)]
    folded: bool,
    #[serde(default)]
    commands: Vec<bool>,
}

/// A walkthrough's numbered steps, what to do beside what should happen as the page's two columns, each half's
/// markdown drawn. A step `commands` marks opens with the quiet line it runs in.
fn numbered(w: &Walkthrough, quiet: Color, dark: bool) -> El {
    let list = col().key("walkthrough-list").gap(space::within);
    (1..).zip(&w.steps).fold(list, |list, (n, words)| {
        let half = |words: &str| {
            theme::markdown(words.trim(), dark)
                .grow(1.0)
                .w(space::s0)
                .min_w(space::s0)
        };
        let step = row()
            .key(format!("walkthrough-step-{n}"))
            .items_start()
            .gap(space::within)
            .child(text(format!("{n}.")).font(type_::BODY).color(quiet));
        // The first arrow parts the two, as `stepParts` does (`deck/items-bounds.mjs`).
        let arrow = ["→", "->"]
            .into_iter()
            .filter_map(|arrow| words.split_once(arrow))
            .min_by_key(|(action, _)| action.len());
        let (action, result) = arrow.unwrap_or((words, ""));
        let halves = row().items_start().gap(space::within).child(half(action));
        let halves = if result.trim().is_empty() {
            halves
        } else {
            halves.child(half(result))
        };
        let runs_in = w
            .runs_in
            .as_ref()
            .filter(|_| w.commands.get(n - 1) == Some(&true));
        let said = col()
            .grow(1.0)
            .min_w(space::s0)
            .children(runs_in.map(|line| note(line, quiet, dark)))
            .child(halves);
        list.child(step.child(said))
    })
}

/// A quiet line of the deck's own, a note's size.
pub(crate) fn note(words: &str, quiet: Color, dark: bool) -> El {
    theme::content(text(words).font(type_::CAPTION).color(quiet).wrap(), dark)
}

/// Words as markdown that draws them as typed.
fn escaped(words: &str) -> String {
    words.chars().fold(String::new(), |mut out, c| {
        if c.is_ascii_punctuation() {
            out.push('\\');
        }
        out.push(if c.is_control() { ' ' } else { c });
        out
    })
}

/// A markdown link reading `words`, whose press `theme::markdown` answers.
fn linked(words: &str, to: &str) -> String {
    let to = to.replace('(', "%28").replace(')', "%29");
    format!("[{}]({to})", escaped(words))
}

fn thread_linked(words: &str, id: &str) -> String {
    linked(words, &format!("/thread/{id}"))
}

/// The page's `.detail` block: a rule down the left, the labels one quiet column in capitals, each value beside
/// its own.
pub(super) fn detail(key: &str, rows: Vec<(String, El)>, k: &theme::Tokens) -> El {
    let caps = type_::spaced(type_::BODY);
    let wide = |label: &str| rune::text::measure(&label.to_uppercase(), &[], caps, None).0;
    let label_w = rows
        .iter()
        .map(|(label, _)| wide(label))
        .fold(0.0, f32::max)
        .ceil();
    let lines = rows.into_iter().fold(
        col().grow(1.0).min_w(space::s0).gap(space::s2),
        |lines, (label, value)| {
            let name = theme::capitals(&label, type_::BODY)
                .color(k.quiet)
                .w(label_w)
                .min_w(label_w);
            lines.child(
                row()
                    .key(format!("{key}-{}", label.to_lowercase().replace(' ', "-")))
                    .items_start()
                    .gap(space::s5)
                    .child(name)
                    .child(value.grow(1.0).min_w(space::s0)),
            )
        },
    );
    row()
        .key(key)
        .w_full()
        .gap(space::s4)
        .child(el().w(RULE).h_full().fill(k.rule))
        .child(lines)
}

/// What a gate's Sign off waits on and what was skipped, each a line with its links.
fn asked(waits_on: &[Waiting], skipped: &[Skipped]) -> Vec<String> {
    let waits: Vec<String> = waits_on
        .iter()
        .map(|each| {
            format!(
                "{} {}",
                thread_linked(&each.title, &each.id),
                escaped(&each.standing)
            )
        })
        .map(|each| each.trim_end().to_string())
        .collect();
    let mut lines = Vec::new();
    if !waits.is_empty() {
        lines.push(format!("Waits on: {}", waits.join(", ")));
    }
    lines.extend(skipped.iter().map(|each| {
        format!(
            "Skipped: {} ({})",
            escaped(&each.command),
            thread_linked(&each.id, &each.id)
        )
    }));
    lines
}

/// A steps thread's list as `threadView` sends it, each step's tick beside its text
/// (fewest-user-steps L4), and whether Done is still to press (L5).
#[derive(Debug, Default, Deserialize)]
struct Steps {
    texts: Vec<String>,
    #[serde(default)]
    done: Vec<bool>,
    /// What is still owed, counted by the view as the card counts it; an older view sends none.
    #[serde(default)]
    owed: Option<usize>,
    open: bool,
}

/// A step's tick (fewest-user-steps spec 6): a box to press while the thread is open, posting the
/// flip to `/step` under its own key, so a second press while the first is out sends nothing; the
/// live reader brings back the stored tick. A tick closes nothing: Done stays the thread's one
/// close (A2).
fn tick_box(n: u32, done: bool, open: bool, ink: Color, rule: Color, dark: bool) -> El {
    let words = format!("{} step {n}", if done { "Untick" } else { "Tick" });
    let mut tick = el()
        .key(format!("tick-{n}"))
        .size(theme::size::badge, theme::size::badge)
        .min_w(theme::size::badge)
        .justify_center()
        .items_center()
        .border(1.0, rule);
    if done {
        tick = tick.child(text("✓").font(type_::CAPTION).color(ink));
    }
    if !open {
        // Closed by Done, the ticks are kept as they were: drawn, never pressed.
        return tick.label(if done { "Ticked" } else { "Not ticked" });
    }
    theme::control(tick, dark)
        .role("checkbox")
        .checked(done)
        .label(words.as_str())
        .help(words.as_str())
        .on_press(move |s: &mut State| {
            if let Some(id) = s.query.id.clone() {
                act::send(
                    &mut s.pending,
                    &format!("tick-{id}-{n}"),
                    Action::Tick { id, n, done: !done },
                );
            }
        })
}

/// A steps thread's list under what is still owed, each step's tick before its text, a ticked
/// step quiet and struck so what is owed stands out, as the HTML page draws it.
fn steps_list(steps: &Steps, ink: Color, k: &theme::Tokens, dark: bool) -> El {
    let ticked = |i: usize| steps.done.get(i).copied().unwrap_or(false);
    let owed = theme::content(
        text(format!(
            "{} of {} owed",
            steps
                .owed
                .unwrap_or_else(|| (0..steps.texts.len()).filter(|&i| !ticked(i)).count()),
            steps.texts.len()
        ))
        .key("steps-owed")
        .font(type_::CAPTION)
        .color(k.quiet),
        dark,
    );
    // Numbered from 1 as `/step` counts them; a step's place in the lists is its number less one.
    let list = steps.texts.iter().zip(1u32..).enumerate().fold(
        col().key("steps").gap(space::within),
        |list, (i, (words, n))| {
            let done = ticked(i);
            let line = format!("{n}. {words}");
            let mut said = text(&line)
                .key(format!("step-{n}"))
                .font(type_::BODY)
                .color(if done { k.quiet } else { ink })
                .wrap();
            if done {
                said = said.strike(0, line.len(), None);
            }
            let mut step = row()
                .items_start()
                .gap(space::within)
                .child(tick_box(n, done, steps.open, ink, k.rule, dark))
                .child(theme::content(said, dark).grow(1.0).min_w(space::s0));
            // A step's command (A8) copies as its span holds it (S10, A11).
            if let Some(span) = crate::thread_table::step_span(words) {
                step = step.child(theme::copy_button(&format!("step-{n}-copy"), span, dark));
            }
            list.child(step)
        },
    );
    col().gap(space::within).child(owed).child(list)
}

/// The least widths the header's parts keep (S11), so a narrow window takes its room in order: the
/// ticket line, then the nav's centring (X/N's mirror square), then the deck code down to
/// `CODE_MIN`, and only then the state, the time and the kind, each down to `CUT_MIN`. Flexbox shares a
/// shortfall by size, not by turn, so the turns are these floors. Those of the last three are what the header's
/// width at the last layout leaves them: the view reads the floors, not the width, so a drag past them runs once a frame.
#[derive(Clone, Copy)]
struct Fit {
    /// The kind line's whole parts, which the floors are added to.
    beside: f32,
    /// The whole widths of the state, the time and the kind, and what the rest of the header takes at its least.
    cut: [f32; 3],
    rest: f32,
    code: f32,
    nav: f32,
    right: f32,
    /// The kind line on one line, and the nav with its code whole.
    line: f32,
    nav_whole: f32,
    /// The back arrow, the dot and the kind line's widest part that a wrapped line keeps whole.
    widest: f32,
}

/// How a part of the kind line meets a header too narrow for it.
#[derive(Clone, Copy, PartialEq)]
enum Gives {
    /// It stays whole.
    Never,
    /// It is cut with "…" to nothing, before all else.
    First,
    /// It is cut to its floor, the one at this place in `Fit::cut`.
    Last(usize),
}

/// One part of the kind line after its state, as drawn: its words and ink, its hover, and how it gives way.
struct Part {
    words: String,
    ink: Color,
    help: Option<String>,
    gives: Gives,
    /// In a box of its own colour, as the page marks a blocking thread.
    boxed: bool,
}

/// The kind line's lettering: capitals, spaced.
const KIND: rune::TextStyle = type_::spaced(type_::BODY);

fn kind_width(words: &str) -> f32 {
    rune::text::measure(&words.to_uppercase(), &[], KIND, None).0
}

impl Part {
    fn width(&self) -> f32 {
        kind_width(&self.words) + if self.boxed { 2.0 * space::s2 } else { 0.0 }
    }
}

impl Fit {
    fn of(th: &Thread, parts: &[Part]) -> Fit {
        let wide = |words: &str| rune::text::measure(words, &[], type_::BODY, None).0;
        let k = &th.kind_line;
        // The kind line with what gives way left out: the accent dot, the whole parts as drawn, and a
        // gap between each two of the row's children (dot, state, parts).
        let fixed = space::s3
            + parts
                .iter()
                .filter(|p| p.gives == Gives::Never)
                .map(Part::width)
                .sum::<f32>()
            + (parts.len() + 1) as f32 * space::within;
        let cut = [0, 1, 2].map(|at| {
            let part = parts.iter().find(|p| p.gives == Gives::Last(at));
            part.map_or_else(|| kind_width(&k.state), Part::width)
        });
        let back = theme::size::row + space::within;
        let n = &th.nav;
        // A code shorter than the least a cut one keeps is never widened to it.
        let code_whole = n.code.as_deref().map_or(0.0, |c| {
            rune::text::measure(c, &[], type_::BODY.mono(), None).0
        });
        let code = code_whole.min(CODE_MIN);
        let arrows = wide("‹") + wide("›") + 2.0 * space::within;
        let nav = arrows + code;
        let right = n
            .position
            .as_deref()
            .map_or(0.0, |p| wide(p) + space::within);
        Fit {
            beside: back + fixed,
            cut,
            // A point spare for rounding.
            rest: 2.0 * space::between + back + fixed + nav + right + 1.0,
            code,
            nav,
            right,
            line: back
                + fixed
                + cut.iter().sum::<f32>()
                + (parts.iter().filter(|p| p.gives == Gives::First))
                    .map(Part::width)
                    .sum::<f32>(),
            nav_whole: arrows + code_whole,
            widest: back
                + space::s3
                + space::within
                + (parts.iter().filter(|p| p.gives == Gives::Never))
                    .map(Part::width)
                    .chain(cut)
                    .fold(0.0, f32::max),
        }
    }

    /// Whether the kind line wraps in a header `width` wide, as the page's does, so the nav keeps the centre:
    /// it is longer than its half, its widest part fits there, and all but its ticket would fit whole.
    fn wraps(&self, width: f32) -> bool {
        let half = (width - 2.0 * space::between - self.nav_whole) / 2.0;
        self.line > half && self.widest <= half && self.rest + self.cut.iter().sum::<f32>() <= width
    }

    /// What a header `width` wide leaves the state, the time and the kind, each cut only once the one before
    /// it is at its least.
    fn floors(rest: f32, cut: [f32; 3], width: f32) -> [f32; 3] {
        let mut short = rest + cut.iter().sum::<f32>() - width;
        cut.map(|whole| {
            let gives = short.clamp(0.0, (whole - CUT_MIN).max(0.0));
            short -= gives;
            whole - gives
        })
    }
}

/// The key Done posts under, before the thread's id: one press in flight at a time on each.
pub const DONE: &str = "done-";

/// The thread a press of this page's own was sent for: Done, or a card's Run or Stop.
pub fn pressed_on(key: &str) -> Option<&str> {
    [DONE, run_card::RUN, run_card::STOP]
        .iter()
        .find_map(|press| key.strip_prefix(press))
}

/// Done (L6): the thread on screen closed at once, no confirm, as the HTML deck's Done posts; the
/// deck closes its ticket in the same write and the live reader brings the closed thread back.
fn done(s: &mut State) {
    if let Some(id) = s.query.id.clone() {
        act::send(&mut s.pending, &format!("{DONE}{id}"), Action::Close { id });
    }
}

/// Off the thread, as the HTML deck's back arrow goes (`app::leave`), to the deck page behind it or
/// else the deck that owns it.
fn leave(s: &mut State, run: Option<String>) {
    let deck = Query {
        screen: "home".into(),
        run,
        all: s.query.all,
        ..Query::default()
    };
    app::leave(s, deck);
}

fn leave_key(run: Option<String>) -> impl Fn(&mut State, &rune::KeyEvent, &mut rune::Tx) -> bool {
    move |s, ev, _| {
        if !matches!(ev.key, Key::Escape | Key::Left) {
            return false;
        }
        leave(s, run.clone());
        true
    }
}

/// The window's route for the same keys, from anywhere on the page: the card's title pressed to open the thread
/// may still have the focus. A focused text field takes both itself, and they never come here; a question open in
/// the reply box keeps them. Ctrl+, and Ctrl+. press the head's ‹ and › from anywhere, the reply box too (A4); at an end,
/// where an arrow is drawn quiet, they do nothing.
pub fn key(s: &mut State, ev: &rune::KeyEvent, tx: &mut rune::Tx) -> bool {
    let chord = match ev.key {
        Key::Command(c @ (',' | '.')) if !ev.mods.alt => Some(c),
        _ => None,
    };
    if chord.is_none() && tx.focused().is_some() && s.regions.reply.confirming.is_some() {
        return false;
    }
    let Some(v) = s.view.regions.get("thread") else {
        return false;
    };
    let Ok(th) = Thread::deserialize(v) else {
        return false;
    };
    if let Some(c) = chord {
        let step = if c == ',' { th.nav.prev } else { th.nav.next };
        if let Some(Step { id, .. }) = step {
            walk(s, id);
        }
        return true;
    }
    leave_key(th.nav.run)(s, ev, tx)
}

/// To the thread `id` beside this one, as the HTML deck's ‹ and › go: the one press both an
/// arrow and its key make.
fn walk(s: &mut State, id: String) {
    let query = Query {
        id: Some(id),
        ..s.query.clone()
    };
    go(s, query);
}

fn named(el: El, name: Option<String>) -> El {
    match name {
        Some(name) => el.label(name.as_str()).help(name),
        None => el,
    }
}

fn arrow(step: Option<Step>, glyph: &str, k: &theme::Tokens, dark: bool) -> El {
    match step {
        None => text(glyph).font(type_::BODY).color(k.quiet),
        Some(Step { id, name }) => named(theme::control(text(glyph), dark), name)
            .font(type_::BODY)
            .color(tok::theme(dark).text)
            .role("link")
            .on_press(move |s: &mut State| walk(s, id.clone())),
    }
}

/// A dashed 2 px rule: dashes stacked past any message's height, out of flow, so the row's clip cuts
/// them where the message ends (the border dash a ring draws overlaps itself on a box this thin).
fn dashes(text: &str, ink: Color) -> El {
    const DASH: f32 = space::s3;
    // A guess at how many wrapped lines the message runs to, with room to spare; the clip does the rest.
    const CHARS_A_LINE: usize = 30;
    const MOST: usize = 400;
    let lines = text.len() / CHARS_A_LINE + text.matches('\n').count() + 4;
    let count = ((lines as f32 * space::card_line / (2.0 * DASH)).ceil() as usize).min(MOST);
    (0..count).fold(
        col()
            .w(RULE)
            .pin(Some(space::s0), Some(space::s0), None, None),
        |stack, _| {
            stack
                .child(el().size(RULE, DASH).fill(ink))
                .child(el().size(RULE, DASH))
        },
    )
}

/// The thread's head, the way back, its kind line, `‹ code ›` and X/N: drawn above the
/// centre's viewport, so it stays put while the thread scrolls under it (spec 7, L5).
pub fn head(v: &serde_json::Value, cx: &mut Cx<State>) -> El {
    // No thread on this screen, or one the view cannot be read as: nothing, never a dead window.
    let Ok(th) = Thread::deserialize(v) else {
        return el();
    };
    let dark = cx.system_dark();
    let (t, k) = (tok::theme(dark), theme::tokens(dark));
    let accent = match th.kind_line.accent.as_str() {
        "green" => k.accent.green,
        "yellow" => k.accent.yellow,
        "red" => k.accent.red,
        "blue" => k.accent.blue,
        _ => k.rule,
    };
    let tone = match th.kind_line.tone.as_str() {
        "pilot" => k.state.pilot,
        "resolved" => k.state.resolved,
        "unacknowledged" => k.state.unacknowledged,
        _ => k.state.waiting,
    };
    // The kind line is as big as the tabs and title above it (the user, 2026-11-21).
    let said =
        |words: &str, ink: Color| theme::content(text(words).font(type_::BODY).color(ink), dark);
    let caps = |words: &str, ink: Color| {
        theme::content(theme::capitals(words, type_::BODY).color(ink), dark)
    };

    let (owner, owner_ink) = k.by.of(&th.kind_line.owner);
    // The page's kind line: its parts a middle dot apart (the walkthrough of 2026-11-21), the owner
    // in its crew colour as the HTML deck's byline is. One line in every window (S11): short of
    // room the ticket line goes first, its "·" with it, and the state, time and kind last, cut with
    // "…" and whole on hover; the owner stays whole.
    let whole = |words: &str, ink: Color, help: Option<&str>| Part {
        words: words.to_string(),
        ink,
        help: help.map(str::to_string),
        gives: Gives::Never,
        boxed: false,
    };
    let dot = || whole("·", k.quiet, None);
    let kl = &th.kind_line;
    // The time is the short form with the whole stamp on hover.
    let mut parts = Vec::new();
    if th.archived {
        parts.extend([dot(), whole("archived", k.quiet, None)]);
    }
    // The page boxes the mark the view ends the kind with.
    let (kind, blocking) = match kl.kind.strip_suffix(" · blocking") {
        Some(kind) => (kind, true),
        None => (kl.kind.as_str(), false),
    };
    let last = |at: usize, part: Part| Part {
        gives: Gives::Last(at),
        ..part
    };
    parts.extend([dot(), last(2, whole(kind, k.quiet, Some(kind)))]);
    if blocking {
        parts.push(Part {
            boxed: true,
            ..whole("blocking", k.accent.red, None)
        });
    }
    parts.extend([
        dot(),
        last(
            1,
            whole(&ago(&kl.at, SystemTime::now()), k.quiet, Some(&kl.at)),
        ),
    ]);
    // The ticket line, as long as the ticket's title: one line cut with "…" before the nav, whole
    // on hover (spec 5); its "·" is in its text, so both give way together.
    if let Some(s) = kl.standing.as_deref() {
        parts.push(Part {
            gives: Gives::First,
            ..whole(&format!("· {s}"), k.quiet, Some(s))
        });
    }
    parts.extend([dot(), whole(owner, owner_ink, None)]);
    // How the header gives way in a narrow window (S11).
    let fit = Fit::of(&th, &parts);
    let (rest, cut) = (fit.rest, fit.cut);
    let (floors, wraps) = cx
        .layout_with("thread-head", move |r| {
            (Fit::floors(rest, cut, r[2]), fit.wraps(r[2]))
        })
        .unwrap_or((cut, false));
    let state = &kl.state;
    let kind = row()
        .key("kind")
        .items_center()
        .grow(1.0)
        .min_w(space::s0)
        .gap(space::within)
        .child(
            el().size(space::s3, space::s3)
                .radius(space::s2)
                .fill(accent),
        )
        .child(
            caps(state, tone)
                .truncate()
                .min_w(floors[0])
                .help(state.as_str()),
        );
    // Wrapped, its first line stays level with the arrows.
    let kind = if wraps {
        kind.flex_wrap()
            .gaps(space::s0, space::within)
            .pt((theme::size::row - type_::BODY.line_height) / 2.0)
    } else {
        kind
    };
    let kind = parts.into_iter().fold(kind, |kind, p| {
        // A middle dot is drawn, never selected with the words it parts.
        let mut part = if p.words == "·" {
            text("·").font(type_::BODY).color(p.ink)
        } else {
            caps(&p.words, p.ink)
        };
        if p.boxed {
            part = part.px(space::s2).radius(space::s2).border(1.0, p.ink);
        }
        part = match p.gives {
            Gives::Never => part,
            Gives::First => part.truncate().min_w(space::s0),
            Gives::Last(at) => part.truncate().min_w(floors[at]),
        };
        kind.child(match p.help {
            Some(help) => part.help(help),
            None => part,
        })
    });

    // The page's header grid (deck.css `body[data-item] header`): `‹ code ›` on the centre, between
    // two equal sides, the kind line on the left and X/N read from the right.
    let nav = row()
        .key("nav")
        .items_center()
        .role("navigation")
        .gap(space::within)
        .child(arrow(th.nav.prev, "‹", &k, dark));
    // A deck named for its worktree gives way after the ticket line and before the state: cut with
    // "…" to eight letters' width, whole on hover; the arrows stay whole (S11).
    let mut nav = nav
        .shrink()
        .min_w(if wraps { fit.nav_whole } else { fit.nav })
        .min_h(theme::size::row);
    if let Some(code) = &th.nav.code {
        nav = nav.child(
            text(code)
                .font(type_::BODY.mono())
                .color(t.text)
                .truncate()
                .min_w(fit.code)
                .help(code.as_str()),
        );
    }
    nav = nav.child(arrow(th.nav.next, "›", &k, dark));
    // The way back at the header's start (thread.html `a.back`), a row-high square to press; an
    // empty square of its size at the end mirrors it, so the nav stays on the centre.
    let run = th.nav.run.clone();
    let square = || {
        row()
            .size(theme::size::row, theme::size::row)
            .min_w(theme::size::row)
    };
    // Each side is as wide as the other while both fit, so the nav sits on the centre; short of
    // room, the kind line keeps its width and X/N's mirror square gives way instead (S11).
    let mut right = row()
        .key("position")
        .grow(1.0)
        .min_w(fit.right)
        .items_center()
        .gap(space::within)
        .justify_end();
    if let Some(position) = &th.nav.position {
        right = right.child(said(position, k.quiet));
    }
    let right = right.child(square().shrink());
    let arrow = theme::control(square(), dark)
        .key("thread-back")
        .justify_center()
        .items_center()
        .role("link")
        .label("Back to deck")
        .help("Back to deck")
        .on_press(move |s: &mut State| leave(s, run.clone()))
        .child(text("←").font(type_::HEADER).color(t.text));
    let left = row()
        .grow(1.0)
        .min_w(if wraps {
            space::s0
        } else {
            fit.beside + floors.iter().sum::<f32>()
        })
        .gap(space::within)
        .child(arrow)
        .child(kind);
    let left = if wraps {
        left.items_start()
    } else {
        left.items_center()
    };

    let head = row().key("thread-head").w_full().gap(space::between);
    let head = if wraps {
        head.items_start()
    } else {
        head.items_center()
    };
    // Escape or ← on a focused head control leaves, as on the thread below it.
    col()
        .on_key(leave_key(th.nav.run))
        .gap(space::between)
        .child(head.child(left).child(nav).child(right))
}

/// A walkthrough's list, under a press that opens and shuts it where the page folds it.
fn steps_shown(w: &Walkthrough, open: bool, k: &theme::Tokens, dark: bool) -> El {
    if !w.folded {
        return numbered(w, k.quiet, dark);
    }
    let ink = if open { tok::theme(dark).text } else { k.quiet };
    let mark = if open { "▾" } else { "▸" };
    let fold = theme::control(row(), dark)
        .key("steps-fold")
        .role("button")
        .expanded(open)
        .child(
            text(format!("{mark} All {} steps", w.steps.len()))
                .font(type_::BODY)
                .color(ink),
        )
        .on_press(|s: &mut State| s.regions.reply.steps_open ^= true);
    let shown = col().items_start().gap(space::within).child(fold);
    if open {
        shown.child(numbered(w, k.quiet, dark).w_full())
    } else {
        shown
    }
}

/// The rest of the thread under its `head`, in the centre's viewport: title, type note, the
/// author over the body, a gate's evidence, a walkthrough's where, who and steps, its
/// screenshots button (`reply::pictures`), the messages, the sent Reply's echo, the resolution and a
/// steps thread's ticks.
pub fn draw(
    v: &serde_json::Value,
    reply: &reply::Local,
    pictures: Option<El>,
    media: &MediaCache,
    cx: &mut Cx<State>,
) -> El {
    let Ok(th) = Thread::deserialize(v) else {
        return el();
    };
    let dark = cx.system_dark();
    let (t, k) = (tok::theme(dark), theme::tokens(dark));
    let line = |words: &str| note(words, k.quiet, dark);
    let plain = |said: &str| {
        theme::content(
            text(said).font(type_::BODY).color(t.text).wrap_anywhere(),
            dark,
        )
    };

    let mut page = col()
        .key("thread")
        .focusable(true)
        .on_key(leave_key(th.nav.run))
        .gap(space::between)
        .child(theme::content(
            text(&th.title).font(type_::TITLE).color(t.text),
            dark,
        ));
    if let Some(note) = &th.type_note {
        page = page.child(line(note));
    }
    // Whose words the body is, straight above it as over a message.
    let mut body = col();
    if let Some(author) = &th.author {
        let (name, ink) = k.by.of(author);
        let name = text(name).key("author").font(type_::BODY).color(ink);
        body = body.child(theme::content(name, dark));
    }
    // Under a Run card's reason the body repeats its command, for a Rune that draws no card: this one draws
    // the reason alone, and the body whole only when it cannot read the card.
    let run = th.run.and_then(|run| RunCard::deserialize(run).ok());
    let said = match &run {
        Some(_) => th.body.lines().next().unwrap_or_default(),
        None => th.body.as_str(),
    };
    page = page.child(body.child(theme::markdown_as_typed(said, dark).key("body")));
    // Above the messages, as on the page: a press adds one, and Stop must not move under the pointer.
    if let Some(run) = &run {
        page = page.child(run_card(run, dark));
    }
    // The post's own files under its body (deck-media spec 3, 4), as a message's are under its words.
    for file in &th.files {
        if let Ok(file) = Descriptor::deserialize(file) {
            page = page.child(media_el(&file, media, dark));
        }
    }
    if let Some(said) = &th.chain_note {
        page = page.child(theme::markdown(said.as_str(), dark).key("chain-note"));
    }
    if let Some(id) = &th.teaches {
        let said = format!("Teaches {}", thread_linked(id, id));
        page = page.child(theme::markdown(said, dark).key("teaches"));
    }
    if !th.evidence.is_empty() {
        let rows = th.evidence.iter().map(|each| {
            let said = match &each.link {
                Some(to) => linked(&each.text, to),
                None => each.text.clone(),
            };
            // A value that is code whole, a SHA or a branch, is not boxed on the page.
            let code = said
                .strip_prefix('`')
                .and_then(|rest| rest.strip_suffix('`'))
                .filter(|code| !code.contains('`'));
            let value = match code {
                Some(code) => plain(code),
                None => theme::markdown(said, dark),
            };
            (each.label.clone(), value)
        });
        page = page.child(detail("evidence", rows.collect(), &k));
    }
    for (i, said) in asked(&th.waits_on, &th.skipped).into_iter().enumerate() {
        page = page.child(theme::markdown(said, dark).key(format!("asked-{i}")));
    }
    // A walkthrough's where, who and steps, under its overview as on the HTML page.
    if let Some(w) = &th.walkthrough {
        let mut rows = Vec::new();
        if let Some(dir) = &w.dir {
            rows.push(("Working directory".to_string(), plain(dir)));
        }
        if let Some(url) = &w.url {
            let web = url.starts_with("http://") || url.starts_with("https://");
            let said = if web {
                theme::markdown(linked(url, url), dark)
            } else {
                plain(url)
            };
            rows.push(("URL".to_string(), said));
        }
        if let Some(login) = &w.login {
            rows.push(("Login".to_string(), theme::markdown(login.as_str(), dark)));
        }
        if !w.steps.is_empty() {
            rows.push((
                "Steps".to_string(),
                steps_shown(w, reply.steps_open, &k, dark),
            ));
        }
        if !rows.is_empty() {
            page = page.child(detail("walkthrough", rows, &k));
        }
    }
    page = page.children(pictures);
    // The sent Reply, until a `you` message past those listed when it was sent is the deck's copy:
    // from that view on it is drawn once, as the deck's.
    let echo = reply.echo().filter(|echo| {
        !th.messages
            .iter()
            .skip(echo.after)
            .any(|message| message.by == "you")
    });
    for (i, message) in th.messages.into_iter().enumerate() {
        // deck.css's `.who`: the crew kind that wrote it in that kind's colour, `you` and the deck's
        // own line quiet; the time beside it in the same ink, the whole stamp on hover.
        let (name, ink) = match message.by.as_str() {
            "you" | "deck" => (message.by.as_str(), k.quiet),
            author => k.by.of(author),
        };
        let by = match &message.at {
            Some(at) => format!("{name} · {}", ago(at, SystemTime::now())),
            None => name.to_string(),
        };
        let mut who = theme::content(text(&by).font(type_::BODY).color(ink), dark);
        if let Some(at) = &message.at {
            who = who.help(at.as_str());
        }
        // deck.css's `.reply`: a 2 px rule down the left, solid for the user, dashed for an agent.
        let mine = message.by == "you";
        let mut rule = el()
            .key(format!(
                "message-{i}-rule-{}",
                if mine { "solid" } else { "dashed" }
            ))
            .w(RULE)
            .h_full();
        rule = if mine {
            rule.fill(k.rule)
        } else {
            rule.clip_soft(space::s0)
                .child(dashes(&message.text, k.rule))
        };
        let said = theme::markdown_as_typed(&message.text, dark);
        let mut body = col()
            .grow(1.0)
            .min_w(space::s0)
            .gap(space::within)
            .padding(space::pad)
            .child(who)
            .child(said);
        // Its files under its words (deck-media spec 1, 3): pictures from the window's cache.
        for file in &message.files {
            if let Ok(file) = Descriptor::deserialize(file) {
                body = body.child(media_el(&file, media, dark));
            }
        }
        if let Some(at) = &message.picked_up_at {
            let age = ago(at, SystemTime::now());
            let said = format!("Picked up {age} by the pilot; nothing failed.");
            body = body.child(line(&said).key("picked-up").help(at.as_str()));
        }
        if let Some(seen) = &message.seen {
            body = body.child(seen_line(seen, SystemTime::now(), dark));
        }
        page = page.child(
            row()
                .key(format!("message-{i}"))
                .w_full()
                .gap(space::pad)
                .child(rule)
                .child(body),
        );
    }
    // The echo: the user's own message, as quiet as a draft, marked sending until the deck has it.
    if let Some(echo) = echo {
        let who = theme::content(
            text("you · sending")
                .key("echo-sending")
                .font(type_::BODY)
                .color(k.quiet),
            dark,
        );
        page = page.child(
            row()
                .key("echo-message")
                .w_full()
                .gap(space::pad)
                .child(el().w(RULE).h_full().fill(k.rule))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(space::s0)
                        .gap(space::within)
                        .padding(space::pad)
                        .child(who)
                        .child(theme::content(
                            text(&echo.text)
                                .key("echo")
                                .font(type_::BODY)
                                .color(t.text_secondary)
                                .wrap_anywhere(),
                            dark,
                        )),
                ),
        );
    }
    if let Some(resolution) = th.resolution {
        let at = th.closed_at.as_deref();
        let said = match at {
            Some(at) => format!("closed · {}", ago(at, SystemTime::now())),
            None => "closed".to_string(),
        };
        let mut closed = theme::content(text(said).font(type_::BODY).color(k.quiet), dark);
        if let Some(at) = at {
            closed = closed.help(at);
        }
        page = page.child(
            col()
                .key("resolution")
                .gap(space::within)
                .padding(space::s4)
                .border(1.0, k.rule)
                .child(closed)
                .child(theme::markdown_as_typed(&resolution, dark)),
        );
    }
    // Straight above the box, where the page has them.
    if let Some(steps) = th.steps {
        page = page.child(steps_list(&steps, t.text, &k, dark));
        if steps.open {
            page = page.child(
                row().child(
                    theme::control(row(), dark)
                        .key("steps-done")
                        .role("button")
                        .label("Done")
                        .padding(space::pad)
                        .border(1.0, k.rule)
                        .fill(t.card)
                        .child(text("Done").font(type_::CAPTION).color(t.text))
                        .on_press(done),
                ),
            );
        }
    }
    page
}
