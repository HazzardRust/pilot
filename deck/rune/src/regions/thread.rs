//! A thread read whole (spec 2): its kind line, its nav (‹ code › X/N), title, type note, body,
//! messages and resolution, every word as `deck/view/thread.mjs` resolved it (L2). Bodies and
//! messages are markdown drawn by rune-kit (L8). The back arrow, Escape or ← leaves it as the HTML
//! deck's arrow does.

use crate::theme::type_;
use rune::tok;
use rune::{Color, Cx, El, Key, col, el, row, text};
use serde::Deserialize;
use std::rc::{Rc, Weak};

use crate::act::{self, Action};
use crate::app::{self, State, go};
use crate::client::Query;
use crate::regions::queue::hhmm;
use crate::regions::reply::Echo;
use crate::theme::{self, space};

/// A message's left rule and its dashes: a stroke's width, not a spacing (so off the 4 grid, like the graph's).
const RULE: f32 = 2.0;

#[derive(Debug, Default)]
pub struct Local {
    /// The reply box's sent Reply, drawn as this thread's last message until the deck's copy is
    /// listed (A4). Weak: the box owns it, and a refusal or another thread's box ends it.
    echo: Weak<Echo>,
}

/// A Reply just pressed: the thread draws its text at once, past the messages it lists now.
pub fn sending(s: &mut State) {
    let Some(echo) = s.regions.reply.sending() else {
        return;
    };
    let listed = s
        .view
        .regions
        .get("thread")
        .and_then(|v| Thread::deserialize(v).ok())
        .map_or(0, |th| th.messages.len());
    echo.after.set(listed);
    s.regions.thread.echo = Rc::downgrade(echo);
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
}

#[derive(Debug, Default, Deserialize)]
struct Nav {
    prev: Option<Step>,
    code: Option<String>,
    run: Option<String>,
    next: Option<Step>,
    position: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Message {
    by: String,
    at: Option<String>,
    text: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Thread {
    title: String,
    kind_line: KindLine,
    nav: Nav,
    type_note: Option<String>,
    body: String,
    #[serde(default)]
    messages: Vec<Message>,
    resolution: Option<String>,
    steps: Option<Steps>,
}

/// A steps thread's list as `threadView` sends it, and whether Done is still to press (L5).
#[derive(Debug, Default, Deserialize)]
struct Steps {
    texts: Vec<String>,
    open: bool,
}

/// The key Done posts under: one press in flight at a time.
const DONE: &str = "done";

/// Done (L6): the thread on screen closed at once, no confirm, as the HTML deck's Done posts; the
/// deck closes its ticket in the same write and the live reader brings the closed thread back.
fn done(s: &mut State) {
    if let Some(id) = s.query.id.clone() {
        act::send(&mut s.pending, DONE, Action::Close { id });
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

/// The window's route for the same keys: nothing has focus when a thread has just opened, so the
/// thread's own handler is not asked until a Tab. A focused field or control keeps its keys.
pub fn key(s: &mut State, ev: &rune::KeyEvent, tx: &mut rune::Tx) -> bool {
    if tx.focused().is_some() {
        return false;
    }
    let Some(v) = s.view.regions.get("thread") else {
        return false;
    };
    let Ok(th) = Thread::deserialize(v) else {
        return false;
    };
    leave_key(th.nav.run)(s, ev, tx)
}

fn arrow(step: Option<Step>, glyph: &str, ink: Color, quiet: Color, dark: bool) -> El {
    match step {
        None => text(glyph).font(type_::BODY).color(quiet),
        Some(Step { id }) => theme::control(text(glyph), dark)
            .font(type_::BODY)
            .color(ink)
            .role("link")
            .on_press(move |s: &mut State| {
                let query = Query {
                    id: Some(id.clone()),
                    ..s.query.clone()
                };
                go(s, query);
            }),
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

pub fn draw(v: &serde_json::Value, local: &Local, cx: &mut Cx<State>) -> El {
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
        _ => k.accent.plain,
    };
    let tone = match th.kind_line.tone.as_str() {
        "pilot" => k.state.pilot,
        "resolved" => k.state.resolved,
        "unacknowledged" => k.state.unacknowledged,
        _ => k.state.waiting,
    };
    let line = |words: &str| theme::content(text(words).font(type_::CAPTION).color(k.quiet), dark);
    // The kind line is as big as the tabs and title above it (the user, 2026-11-21).
    let said =
        |words: &str, ink: Color| theme::content(text(words).font(type_::BODY).color(ink), dark);

    // The accent bar is a text line tall at most, and the time is the short form with the whole stamp on hover.
    let at = said(&hhmm(Some(&th.kind_line.at)), k.quiet).help(th.kind_line.at.as_str());
    let (owner, owner_ink) = k.by.of(&th.kind_line.owner);
    // The page's kind line: its parts a middle dot apart (the walkthrough of 2026-11-21), the owner
    // in its crew colour as the HTML deck's byline is.
    let parts = [
        Some(said(&th.kind_line.state, tone).wrap()),
        Some(said(&th.kind_line.kind, k.quiet)),
        Some(at),
        th.kind_line.standing.as_deref().map(|s| said(s, k.quiet)),
        Some(said(owner, owner_ink)),
    ];
    // A kind line too long for its column wraps onto a second line; the row grows and the nav and
    // X/N stay centred on it.
    let kind = parts.into_iter().flatten().enumerate().fold(
        row()
            .key("kind")
            .items_center()
            .flex_wrap()
            .grow(1.0)
            .min_w(space::s0)
            .gap(space::within)
            .child(el().size(space::s2, space::s3).fill(accent)),
        |kind, (i, part)| {
            let kind = if i == 0 {
                kind
            } else {
                kind.child(text("·").font(type_::BODY).color(k.quiet))
            };
            kind.child(part)
        },
    );

    // The page's header grid (deck.css `body[data-item] header`): `‹ code ›` on the centre, between
    // two equal sides, the kind line on the left and X/N read from the right.
    let mut nav = row()
        .key("nav")
        .items_center()
        .role("navigation")
        .gap(space::within)
        .child(arrow(th.nav.prev, "‹", t.text, k.quiet, dark));
    if let Some(code) = &th.nav.code {
        nav = nav.child(text(code).font(type_::BODY.mono()).color(t.text));
    }
    nav = nav.child(arrow(th.nav.next, "›", t.text, k.quiet, dark));
    // The way back at the header's start (thread.html `a.back`), a row-high square to press; an
    // empty square of its size at the end mirrors it, so the nav stays on the centre.
    let run = th.nav.run.clone();
    let square = || {
        row()
            .size(theme::size::row, theme::size::row)
            .min_w(theme::size::row)
    };
    let mut right = row()
        .key("position")
        .grow(1.0)
        .min_w(space::s0)
        .items_center()
        .gap(space::within)
        .justify_end();
    if let Some(position) = &th.nav.position {
        right = right.child(said(position, k.quiet));
    }
    let right = right.child(square());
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
        .min_w(space::s0)
        .items_center()
        .gap(space::within)
        .child(arrow)
        .child(kind);

    let mut page = col()
        .key("thread")
        .focusable(true)
        .on_key(leave_key(th.nav.run))
        .gap(space::between)
        .child(
            row()
                .key("thread-head")
                .w_full()
                .items_center()
                .gap(space::between)
                .child(left)
                .child(nav)
                .child(right),
        )
        .child(theme::separator(dark))
        .child(theme::content(
            text(&th.title).font(type_::HEADER).color(t.text),
            dark,
        ));
    if let Some(note) = &th.type_note {
        page = page.child(line(note));
    }
    page = page.child(theme::markdown(th.body, dark).key("body"));
    if let Some(steps) = th.steps {
        let list = steps.texts.iter().enumerate().fold(
            col().key("steps").gap(space::within),
            |list, (i, step)| {
                list.child(theme::content(
                    text(format!("{}. {step}", i + 1))
                        .key(format!("step-{}", i + 1))
                        .font(type_::BODY)
                        .color(t.text)
                        .wrap(),
                    dark,
                ))
            },
        );
        page = page.child(list);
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
    // The sent Reply, until a `you` message past those listed when it was sent is the deck's copy:
    // from that view on it is drawn once, as the deck's.
    let echo = local.echo.upgrade().filter(|echo| {
        let copied = th
            .messages
            .iter()
            .skip(echo.after.get())
            .any(|message| message.by == "you");
        if copied {
            echo.landed.set(true);
        }
        !echo.landed.get()
    });
    for (i, message) in th.messages.into_iter().enumerate() {
        // deck.css's `.who`: the crew kind that wrote it in that kind's colour, `you` and the deck's
        // own line quiet; the time beside it in the same ink, the whole stamp on hover.
        let (name, ink) = match message.by.as_str() {
            "you" | "deck" => (message.by.as_str(), k.quiet),
            author => k.by.of(author),
        };
        let by = match &message.at {
            Some(at) => format!("{name} · {}", hhmm(Some(at))),
            None => name.to_string(),
        };
        let mut who = theme::content(text(&by).font(type_::CAPTION).color(ink), dark);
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
        page = page.child(
            row()
                .key(format!("message-{i}"))
                .w_full()
                .gap(space::pad)
                .child(rule)
                .child(
                    col()
                        .grow(1.0)
                        .gap(space::within)
                        .padding(space::pad)
                        .child(who)
                        .child(theme::markdown(message.text, dark)),
                ),
        );
    }
    // The echo: the user's own message, as quiet as a draft, marked sending until the deck has it.
    if let Some(echo) = echo {
        let who = theme::content(
            text("you · sending")
                .key("echo-sending")
                .font(type_::CAPTION)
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
                        .gap(space::within)
                        .padding(space::pad)
                        .child(who)
                        .child(theme::content(
                            text(&echo.text)
                                .key("echo")
                                .font(type_::BODY)
                                .color(t.text_secondary)
                                .wrap(),
                            dark,
                        )),
                ),
        );
    }
    if let Some(resolution) = th.resolution {
        page = page.child(
            col()
                .key("resolution")
                .gap(space::within)
                .child(line("closed"))
                .child(theme::markdown(resolution, dark)),
        );
    }
    page
}
