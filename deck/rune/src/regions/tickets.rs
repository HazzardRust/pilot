//! The Tickets panel as `deck/view/tickets.mjs` resolved it (spec 2, 3): Add on its title row, then the red, yellow and green
//! queues, each a fold served shut whose open set is the window's prefs per deck (A4). A row's arrows move it
//! one place, gated on the move in flight until a newer view lands (6c: two quick presses moved it twice);
//! its play asks Confirm before it posts `Switch`, and a pending switch's Cancel posts `CancelSwitch`. A press the
//! deck refuses says why under its ticket until one that works.

use std::collections::{BTreeMap, HashSet};
use std::f32::consts::FRAC_PI_2;

use crate::theme::type_;
use rune::tok;
use rune::{Cursor, Cx, Drag, El, Phase, Tracked, Tx, col, el, icon, row, text};
use rune_kit::glyphs;
use serde::Deserialize;

use super::edge_tab::counted;
use super::notifications::{keep, names, open_from};
use super::queue::accent;
use super::underlined;
use crate::act::{self, Pending};
use crate::act_deck::DeckAction;
use crate::app::State;
use crate::layout::Places;
use crate::prefs::Prefs;
use crate::theme::{self, space};

/// The panel's window state: the ticket whose move is in flight and its place in its queue when pressed,
/// and the row whose play is asking Confirm.
///
/// A row dragged by its grip follows the pointer by `dragging`'s (id, offset); on the drop it owes
/// `owed`'s (id, up, moves left) one-place moves, each sent once the deck has answered the one before.
#[derive(Debug, Default)]
pub struct Local {
    pub moving: Option<String>,
    pub moved_at: u64,
    pub confirming: Option<String>,
    pub dragging: Option<(String, f32)>,
    pub owed: Option<(String, bool, u32)>,
    /// The `threads` and `spec` folds open under a row, as `<id>-threads` / `<id>-spec`.
    pub shown: HashSet<String>,
    /// The deck's refusals, each by its ticket's id, or `ADD_KEY` for Add's.
    pub refused: BTreeMap<String, String>,
    /// Where each row is drawn, read when one is picked up (rune-memory L8).
    places: Places,
    /// The queue of the row in hand as it was then: each row and its middle's y, in order. Rows differ in
    /// height, so a drop is placed by where the rows were, not by a pitch.
    mids: Vec<(String, f32)>,
}

/// What the page names a ticket-making thread (`TICKET_MAKING_TITLE`).
const ADD: &str = "Add";
/// The `act::send` key of Add.
const ADD_KEY: &str = "tickets-add";

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct CanMove {
    up: bool,
    down: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Questions {
    count: u32,
    blocking: u32,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Artefact {
    name: String,
    gate1: String,
    /// The version a private plan was signed at, 7 characters.
    version: Option<String>,
}

impl Artefact {
    /// As the page's `renderPlan` words it.
    fn words(&self) -> String {
        match &self.version {
            Some(version) => format!("{} at {version}", self.name),
            None => self.name.clone(),
        }
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Thread {
    id: String,
    kind: String,
    title: String,
}

/// What a ticket waits on (`deck/waiting.mjs` `waitOf`): the user's step, its mark's words, and the tickets it starts after.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Waiting {
    step: Option<Step>,
    words: String,
    after: Vec<Thread>,
}

#[derive(Debug, Deserialize)]
struct Step {
    id: String,
}

/// A row as the page's `renderTicketRow` draws it: its title, state and arrows, and the further lines.
#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Row {
    id: String,
    name: String,
    state: String,
    waiting: Option<Waiting>,
    can_move: CanMove,
    switch: Option<String>,
    /// `main` or `co-pilot`: the lane that takes it next.
    next: Option<String>,
    /// `in-hand` or `co-pilot`: the row the page sets apart (`li.in-hand`, `li.co-pilot-held`).
    mark: Option<String>,
    live: bool,
    recut: Option<String>,
    questions: Questions,
    /// The signed plan's layers and slices, the view's words, drawn as given.
    parts: Option<String>,
    /// What stands for them before a plan is signed; the view's words, drawn as given.
    size: Option<String>,
    artefact: Option<Artefact>,
    threads: Vec<Thread>,
    spec: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Group {
    colour: String,
    label: String,
    /// How many of its rows wait on a step of the user's own, said after the count.
    waiting: usize,
    rows: Vec<Row>,
}

/// A running self-right (self-right spec 9): the view's one line, drawn as given.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Running {
    id: String,
    line: String,
}

/// A waiting reminder (system-reminders spec 5): `when` is the view's words, drawn as given.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Reminder {
    id: String,
    title: String,
    when: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Tickets {
    repo: Option<String>,
    groups: Vec<Group>,
    running: Vec<Running>,
    reminders: Vec<Reminder>,
}

/// Sends a write under `key`, shown sent until the deck answers; the live reader brings the view
/// that follows, and `answered` says what the deck made of it.
fn send(s: &mut State, key: &str, action: DeckAction) {
    act::send(&mut s.pending, key, action);
}

/// The deck's answer to a write sent from here (`key` names the control): a refusal or a failure is kept for
/// its ticket's row until a press there works, and a move that was not taken lifts its gate at once.
pub fn answered(local: &mut Tracked<Local>, key: &str, refused: Option<String>) {
    let ticket = key.strip_prefix("ticket-").and_then(|k| k.rsplit_once('-'));
    let (of, part) = match ticket {
        Some(named) => named,
        None if key == ADD_KEY => (ADD_KEY, ""),
        None => return,
    };
    match refused {
        Some(reason) => {
            // Logged too: a ticket closed meanwhile has no row to say it under.
            eprintln!("pilot-deck: {key}: {reason}");
            local.refused.insert(of.into(), reason);
            if part == "move" {
                local.moving = None;
                local.owed = None;
            }
        }
        // Looked up first: writing to `local` builds the pane again.
        None if local.refused.contains_key(of) => {
            local.refused.remove(of);
        }
        None => {}
    }
}

/// The deck's reason under what it refused, in the page's `.refused` ink.
fn refusal(local: &Local, of: &str, dark: bool) -> Option<El> {
    let reason = local.refused.get(of)?;
    let ink = theme::tokens(dark).state.waiting;
    let said = said(reason, ink).key(format!("ticket-{of}-refused"));
    Some(theme::content(said, dark))
}

/// Sends the next move a drop owes, once the one before has been answered.
pub fn carry(s: &mut State) {
    let Some((id, up, left)) = s.regions.tickets.owed.clone() else {
        return;
    };
    let key = format!("ticket-{id}-move");
    if s.pending.is_sent(&key) {
        return;
    }
    s.regions.tickets.owed = (left > 1).then(|| (id.clone(), up, left - 1));
    send(s, &key, DeckAction::Move { id, up });
}

/// Each row of ticket `id`'s queue and its middle's y; none while a row is not drawn yet, which would place
/// a drop among too few.
fn mids_of(s: &State, id: &str) -> Option<Vec<(String, f32)>> {
    let view = Tickets::deserialize(s.view.regions.get("tickets")?).ok()?;
    let holds = |g: &Group| g.rows.iter().any(|r| r.id == id);
    let group = view.groups.into_iter().find(holds)?;
    let mid = |r: Row| {
        let [_, y, _, h] = s.regions.tickets.places.rect(&r.id)?;
        Some((r.id, y + h / 2.0))
    };
    group.rows.into_iter().map(mid).collect()
}

/// The grip: the row follows the pointer, and the drop owes one move per row whose middle it passed,
/// kept in its queue.
fn drag(s: &mut State, id: &str, d: &mut Drag, tx: &mut Tx) {
    match d.phase {
        // A row whose drop would be refused does not follow the pointer either.
        Phase::Down if in_flight(s) || s.regions.tickets.owed.is_some() => {}
        Phase::Down => {
            // The row's middle before it moves: the drop is that plus the pointer's travel.
            let mids = mids_of(s, id).unwrap_or_default();
            let own = mids.iter().find(|(row, _)| row == id);
            d.data = own.map_or(0.0, |(_, mid)| *mid);
            s.regions.tickets.mids = mids;
            s.regions.tickets.dragging = Some((id.to_string(), 0.0));
        }
        Phase::Move if s.regions.tickets.dragging.is_none() => {}
        Phase::Move => {
            tx.instant();
            s.regions.tickets.dragging = Some((id.to_string(), d.dy));
        }
        Phase::Up => {
            tx.instant();
            s.regions.tickets.dragging = None;
            let mids = std::mem::take(&mut s.regions.tickets.mids);
            let at = mids.iter().position(|(row, _)| row == id);
            if d.cancelled() || in_flight(s) || s.regions.tickets.owed.is_some() {
                return;
            }
            let (Some(at), Some(was)) = (at, place_of(s, id)) else {
                return;
            };
            let y = d.data + d.dy;
            let to = mids
                .iter()
                .enumerate()
                .filter(|(j, (_, mid))| *j != at && *mid < y)
                .count();
            let Ok(left) = u32::try_from(to.abs_diff(at)) else {
                return;
            };
            if left == 0 {
                return;
            }
            // The arrows' gate holds until the view shows the ticket off the place it was dropped from.
            let local = &mut *s.regions.tickets;
            (local.moving, local.moved_at) = (Some(id.to_string()), was);
            local.owed = Some((id.to_string(), to < at, left));
            carry(s);
        }
    }
}

/// `button` pressing `then` unless its write is out, when it is drawn disabled.
fn pressing(button: El, sent: bool, then: impl Fn(&mut State) + 'static) -> El {
    if sent {
        button.disabled(true)
    } else {
        button.on_press(then)
    }
}

/// A ticket's place in its queue and that queue's length, in the view the window holds now.
fn queue_of(s: &State, id: &str) -> Option<(u64, usize)> {
    let view = Tickets::deserialize(s.view.regions.get("tickets")?).ok()?;
    view.groups.iter().find_map(|g| {
        let at = g.rows.iter().position(|r| r.id == id)?;
        Some((at as u64, g.rows.len()))
    })
}

/// A ticket's place in its queue in the view the window holds now.
fn place_of(s: &State, id: &str) -> Option<u64> {
    queue_of(s, id).map(|(at, _)| at)
}

/// A move is in flight until the view shows its ticket off the place it was pressed or dropped at.
fn in_flight(s: &State) -> bool {
    let local = &s.regions.tickets;
    local
        .moving
        .as_deref()
        .is_some_and(|moving| place_of(s, moving) == Some(local.moved_at))
}

/// An arrow: posts nothing while a move is in flight, that is until the view shows the ticket moved off
/// the place it was pressed at. The deck's `seq` counts replies, not moves, so it cannot say so. A move
/// the deck did not take lifts the gate at once.
fn move_ticket(s: &mut State, id: &str, up: bool) {
    if in_flight(s) || s.regions.tickets.owed.is_some() {
        return;
    }
    let Some(at) = place_of(s, id) else { return };
    s.regions.tickets.moving = Some(id.to_string());
    s.regions.tickets.moved_at = at;
    let action = DeckAction::Move {
        id: id.to_string(),
        up,
    };
    send(s, &format!("ticket-{id}-move"), action);
}

/// Opens or shuts one queue's fold on this deck, and keeps it.
fn toggle(s: &mut State, repo: &str, colour: &str) {
    let open = s.prefs.folds.entry(repo.to_string()).or_default();
    if !open.remove(colour) {
        open.insert(colour.to_string());
    }
    keep(&s.prefs);
}

/// A glyph button that cannot be pressed, so it carries no hover.
fn inert(key: String, label: &str, t: &tok::Theme) -> El {
    text(label)
        .key(key)
        .font(type_::CAPTION)
        .color(t.text)
        .role("button")
}

fn button(key: String, label: &str, t: &tok::Theme, dark: bool) -> El {
    theme::control(inert(key, label, t), dark)
}

/// deck.css `button`: a hairline box round the words.
fn boxed(key: String, label: &str, dark: bool) -> El {
    button(key, label, &tok::theme(dark), dark)
        .font(type_::BODY)
        .px(space::pad)
        .radius(0.0)
        .border(1.0, theme::tokens(dark).rule)
}

/// What the page calls the play glyph.
const PLAY: &str = "Continue";

/// How much of its lane's colour lights a pending switch (deck.css `button[data-switch="pending"]`: `35%`).
const LIT_TINT: f32 = 0.35;

/// The row's Continue as its `switch` names it: play then Confirm, the lit pending with Cancel, or locked.
fn continue_of(
    r: &Row,
    repo: &str,
    local: &Local,
    pending: &Pending,
    lane: rune::Color,
    t: &tok::Theme,
    dark: bool,
) -> Option<El> {
    let key = |part: &str| format!("ticket-{}-{part}", r.id);
    let (repo, to) = (repo.to_string(), r.id.clone());
    let (cancel, confirm) = (key("cancel"), key("confirm"));
    match r.switch.as_deref()? {
        "pending" => Some(
            col()
                .items_start()
                .gap(space::within)
                .child(
                    inert(key("switching"), "switching…", t)
                        .font(type_::BODY)
                        .px(space::pad)
                        .border(1.0, lane)
                        .fill(lane.alpha(LIT_TINT)),
                )
                .child(pressing(
                    boxed(cancel.clone(), "Cancel", dark),
                    pending.is_sent(&cancel),
                    move |s: &mut State| {
                        let (repo, to) = (repo.clone(), to.clone());
                        if names(s, "tickets", &to) {
                            send(s, &cancel, DeckAction::CancelSwitch { repo, to });
                        }
                    },
                )),
        ),
        "locked" => Some(
            inert(key("play"), "▶", t)
                .label(PLAY)
                .help(PLAY)
                .color(t.text_secondary)
                .disabled(true),
        ),
        _ if local.confirming.as_deref() == Some(r.id.as_str()) => {
            let back = |s: &mut State| s.regions.tickets.confirming = None;
            let yes = pressing(
                boxed(confirm.clone(), "Confirm", dark),
                pending.is_sent(&confirm),
                move |s: &mut State| {
                    s.regions.tickets.confirming = None;
                    let (repo, to) = (repo.clone(), to.clone());
                    if names(s, "tickets", &to) {
                        send(s, &confirm, DeckAction::Switch { repo, to });
                    }
                },
            );
            let no = boxed(key("keep"), "Cancel", dark).on_press(back);
            let ask = format!("Switch to {}?", r.name);
            let sure = theme::confirm_row(&key("sure"), &ask, yes, no, dark);
            // Wider than the column with a long name: it wraps, never cut at both ends.
            Some(sure.shrink().min_w(0.0).justify_center().modal(true, back))
        }
        _ => Some(
            button(key("play"), "▶", t, dark)
                .label(PLAY)
                .help(PLAY)
                .on_press(move |s: &mut State| {
                    if names(s, "tickets", &to) {
                        s.regions.tickets.confirming = Some(to.clone());
                    }
                }),
        ),
    }
}

/// At least a row-high square, holding one control, or nothing, centred.
fn slot(control: Option<El>) -> El {
    let square = row()
        .min_w(theme::size::row)
        .h(theme::size::row)
        .justify_center()
        .items_center();
    match control {
        Some(control) => square.child(control),
        None => square,
    }
}

/// A red outlined badge (deck.css `.badge`): the label in the `red` token, a 1 px stroke of it, the
/// button's corner.
fn badge(label: &str, dark: bool) -> El {
    let red = theme::tokens(dark).accent.red;
    text(label)
        .font(type_::CAPTION)
        .color(red)
        .border(1.0, red)
        .radius(theme::radius::button)
        .px(space::s2)
}

/// One line of a row's text, in `ink`.
fn said(words: impl Into<String>, ink: rune::Color) -> El {
    text(words.into()).font(type_::BODY).color(ink).wrap()
}

/// A fold under a row (`threads`, `spec`), shut until pressed, kept in the window's state only.
fn fold_of(id: &str, part: &str, local: &Local, t: &tok::Theme, dark: bool) -> (El, bool) {
    let key = format!("{id}-{part}");
    let open = local.shown.contains(&key);
    // The Queue fold's chevron (queue.rs), turned to point right while shut: the text face has no `▸`.
    let turn = if open { 0.0 } else { -FRAC_PI_2 };
    let summary = theme::control(row(), dark)
        .key(format!("ticket-{key}"))
        .role("button")
        .label(part)
        .gap(space::s2)
        .self_start()
        .center_y()
        .child(
            icon(&glyphs::CHEVRON_DOWN, space::s4)
                .key(format!("ticket-{key}-arrow"))
                .rotate(turn)
                .color(t.text_secondary),
        )
        .child(said(part, t.text_secondary))
        .on_press(move |s: &mut State| {
            let shown = &mut s.regions.tickets.shown;
            if !shown.remove(&key) {
                shown.insert(key.clone());
            }
        });
    (summary, open)
}

/// A link line: `words` opening thread `id`.
fn link(words: impl Into<String>, id: &str, ink: rune::Color, dark: bool) -> El {
    let id = id.to_string();
    let words = underlined(&words.into(), ink).font(type_::BODY).wrap();
    theme::control(words, dark)
        .role("link")
        .self_start()
        .on_press(move |s: &mut State| open_from(s, "tickets", &id))
}

/// The row's text column, as `renderTicketRow` lays it out: `next`, the title, then live, the state,
/// re-cut and the questions on one line, the size, the artefact, and the two folds.
/// The co-pilot's row also says so, in its lane's blue: across the top, where the page writes it down the edge.
/// A pending switch stands under them, before the folds.
fn lines(
    r: &Row,
    colour: &str,
    local: &Local,
    switching: Option<El>,
    t: &tok::Theme,
    dark: bool,
) -> El {
    let tk = theme::tokens(dark);
    let mut body = col().grow(1.0).min_w(0.0).gap(space::s2);
    if r.mark.as_deref() == Some("co-pilot") {
        body = body.child(said("co-pilot", tk.state.pilot).key(format!("ticket-{}-lane", r.id)));
    }
    if let Some(lane) = &r.next {
        let ink = if lane == "co-pilot" {
            tk.state.pilot
        } else {
            tk.state.waiting
        };
        body = body.child(said("next", ink).key(format!("ticket-{}-next", r.id)));
    }
    let title = theme::control(underlined(&r.name, t.text), dark)
        .font(type_::HEADER)
        .wrap()
        .role("link")
        .self_start()
        .key(format!("ticket-{}-title", r.id));
    let to = r.id.clone();
    body = body.child(title.on_press(move |s: &mut State| open_from(s, "tickets", &to)));
    let mut state = row().gap(space::s2).flex_wrap();
    if r.live {
        state = state.child(said("live", tk.state.waiting));
    }
    state = state.child(theme::content(
        // deck.css `.ticket-state[data-state]`: the state in its queue's colour.
        said(&r.state, accent(&tk, colour)).key(format!("ticket-{}-state", r.id)),
        dark,
    ));
    let waiting = r.waiting.as_ref();
    if let Some((step, words)) = waiting.and_then(|w| Some((w.step.as_ref()?, &w.words))) {
        let key = format!("ticket-{}-waiting", r.id);
        // A long mark wraps short of the controls beside it.
        let mark = link(words, &step.id, tk.state.waiting, dark).key(key);
        state = state.child(mark.shrink().min_w(0.0));
    }
    if let Some(why) = &r.recut {
        let key = format!("ticket-{}-recut", r.id);
        state = state.child(badge("re-cut", dark).key(key).help(why.as_str()));
    }
    let q = &r.questions;
    if q.count > 0 {
        let plural = if q.count == 1 { "" } else { "s" };
        let blocking = match q.blocking {
            0 => String::new(),
            n => format!(" ({n} blocking)"),
        };
        let words = format!("{} question{plural}{blocking}", q.count);
        state = state.child(said(words, tk.state.waiting));
    }
    if q.blocking > 0 {
        let key = format!("ticket-{}-blocking", r.id);
        state = state.child(badge("blocking", dark).key(key));
    }
    body = body.child(state);
    let after = waiting.map_or(&[][..], |w| &w.after);
    if !after.is_empty() {
        let mut line = row().gap(space::s2).flex_wrap();
        line = line.child(said("after", t.text_secondary));
        for one in after {
            let key = format!("ticket-{}-after-{}", r.id, one.id);
            let title = link(&one.title, &one.id, t.text_secondary, dark).key(key);
            line = line.child(title.shrink().min_w(0.0));
        }
        body = body.child(line);
    }
    if let Some(parts) = &r.parts {
        let key = format!("ticket-{}-parts", r.id);
        body = body.child(said(parts, t.text_secondary).key(key));
    }
    if let Some(size) = &r.size {
        let key = format!("ticket-{}-size", r.id);
        body = body.child(said(size, t.text_secondary).key(key));
    }
    match &r.artefact {
        Some(a) if a.gate1.is_empty() => body = body.child(said(a.words(), t.text)),
        Some(a) => body = body.child(link(a.words(), &a.gate1, t.text, dark)),
        None => {}
    }
    body = body.children(switching);
    if !r.threads.is_empty() {
        let (summary, open) = fold_of(&r.id, "threads", local, t, dark);
        body = body.child(summary);
        if open {
            for one in &r.threads {
                let key = format!("ticket-{}-thread-{}", r.id, one.id);
                // Its kind is not part of the link.
                let title = link(&one.title, &one.id, t.text, dark).key(key);
                // A long title wraps short of the controls beside it.
                let title = title.shrink().min_w(0.0);
                let line = row().gap(space::s2).flex_wrap();
                body = body.child(line.child(said(&one.kind, t.text)).child(title));
            }
        }
    }
    let (summary, open) = fold_of(&r.id, "spec", local, t, dark);
    body = body.child(summary);
    if open {
        body = body.child(theme::markdown(r.spec.as_str(), dark));
    }
    body.children(refusal(local, &r.id, dark))
}

/// The row in hand's tint and its edge's width (deck.css: `14%`, `inset 3px`).
const HAND_TINT: f32 = 0.14;
const HAND_BAR: f32 = 3.0;

/// What every row of a panel is drawn against.
struct Around<'a> {
    repo: &'a str,
    local: &'a Local,
    pending: &'a Pending,
    t: &'a tok::Theme,
    dark: bool,
}

fn ticket_row(r: &Row, colour: &str, around: &Around) -> El {
    let Around {
        repo,
        local,
        pending,
        t,
        dark,
    } = *around;
    let key = format!("ticket-{}", r.id);
    let place = local.places.at(&r.id);
    let tk = theme::tokens(dark);
    // The co-pilot lane's switch is lit in its blue, any other in the main slot's amber.
    let lit = if colour == "yellow" {
        tk.state.pilot
    } else {
        tk.state.waiting
    };
    let play = continue_of(r, repo, local, pending, lit, t, dark);
    // A play asking Confirm takes the whole row, as the page blanks the row around its confirm step.
    if local.confirming.as_deref() == Some(r.id.as_str()) {
        let sure = row()
            .key(key)
            .drawn_rect_into(&place)
            .w_full()
            .pl(space::s3)
            .pr(space::s4)
            .justify_center();
        return sure.children(play);
    }
    let (switching, play) = match r.switch.as_deref() {
        Some("pending") => (play, None),
        _ => (None, play),
    };
    // The page's controls column: up at the top, play in the middle, down at the bottom.
    let arrow = |up: bool, can: bool, glyph: &str| {
        can.then(|| {
            let id = r.id.clone();
            let (part, name) = if up {
                ("up", "Move up")
            } else {
                ("down", "Move down")
            };
            let sent = pending.is_sent(&format!("ticket-{id}-move"));
            pressing(
                button(format!("ticket-{}-{part}", r.id), glyph, t, dark)
                    .label(name)
                    .help(name),
                sent,
                move |s: &mut State| move_ticket(s, &id, up),
            )
        })
    };
    let controls = col()
        .self_stretch()
        .justify_between()
        .child(slot(arrow(true, r.can_move.up, "↑")))
        .child(slot(play))
        .child(slot(arrow(false, r.can_move.down, "↓")));
    // A row the arrows cannot move (alone in its queue, or its lane locked) has no grip either.
    let grip = (r.can_move.up || r.can_move.down).then(|| {
        let id = r.id.clone();
        text("⠿")
            .key(format!("ticket-{}-grip", r.id))
            .font(type_::BODY)
            .color(t.text_secondary)
            .role("button")
            .label("Drag to move")
            .help("Drag to move")
            .cursor(Cursor::Grab)
            .on_drag(move |s: &mut State, d: &mut Drag, tx: &mut Tx| drag(s, &id, d, tx))
    });
    let line = row()
        .pr(space::s4)
        .gap(space::within)
        .child(lines(r, colour, local, switching, t, dark))
        .child(controls)
        .child(slot(grip).self_center());
    // deck.css `li.in-hand` / `li.co-pilot-held`: the row tinted at 14% of its lane's colour, a 3 px bar
    // down its left edge, its text where an unmarked row's is.
    let lane = match r.mark.as_deref() {
        Some("in-hand") => Some(tk.state.waiting),
        Some("co-pilot") => Some(tk.state.pilot),
        _ => None,
    };
    let line = match lane {
        Some(ink) => row()
            .key(key)
            .w_full()
            .fill(ink.alpha(HAND_TINT))
            .child(
                el().key(format!("ticket-{}-bar", r.id))
                    .w(HAND_BAR)
                    .self_stretch()
                    .fill(ink),
            )
            .child(line.grow(1.0).min_w(0.0).pl(space::s3 - HAND_BAR)),
        None => line.key(key).w_full().pl(space::s3),
    };
    let line = line.drawn_rect_into(&place);
    match &local.dragging {
        Some((id, dy)) if *id == r.id => line.offset(0.0, *dy),
        _ => line,
    }
}

/// Add, which opens a ticket-making thread for the deck in hand; none on the overview.
pub fn add(s: &State, dark: bool) -> Option<El> {
    let repo = s.view.regions.get("tickets")?["repo"].as_str()?.to_string();
    let add = boxed(ADD_KEY.into(), ADD, dark);
    let sent = s.pending.is_sent(ADD_KEY);
    Some(pressing(add, sent, move |s: &mut State| {
        let (name, repo) = (ADD.to_string(), repo.clone());
        send(s, ADD_KEY, DeckAction::Create { name, repo });
    }))
}

/// Whether the queue holds the row in hand or the co-pilot's.
fn held(g: &Group) -> bool {
    g.rows.iter().any(|r| r.mark.is_some())
}

/// The waiting reminders under a queue's heading in the quiet grey (deck.css `.reminders`), each opening its
/// thread, whose Close cancels it; nothing with none waiting.
fn reminders_of(reminders: &[Reminder], t: &tok::Theme, dark: bool) -> Option<El> {
    if reminders.is_empty() {
        return None;
    }
    let heading = text("REMINDERS")
        .key("tickets-reminders")
        .ml(space::s3)
        .font(type_::HEADER)
        .color(t.text_secondary);
    let list = col().gap(space::within).child(heading);
    Some(list.children(reminders.iter().map(|one| {
        let key = format!("reminder-{}", one.id);
        col()
            .gap(space::s2)
            .pl(space::s3)
            .child(link(&one.title, &one.id, t.text, dark).key(key.clone()))
            .child(said(&one.when, t.text_secondary).key(format!("{key}-when")))
    })))
}

pub fn draw(
    v: &serde_json::Value,
    local: &Local,
    prefs: &Prefs,
    pending: &Pending,
    cx: &mut Cx<State>,
) -> El {
    // A region the view cannot be read as draws empty rather than taking the window down.
    let view = Tickets::deserialize(v).unwrap_or_default();
    let dark = cx.system_dark();
    let t = tok::theme(dark);
    const NONE: &str = "no tickets";
    // The overview draws nothing, as the HTML deck draws tickets only on a tab (render-rail.mjs).
    let Some(repo) = view.repo else {
        return col().key("tickets");
    };
    let panel = col().key("tickets").gap(space::between);
    let mut panel = panel.children(refusal(local, ADD_KEY, dark));
    for right in &view.running {
        let key = format!("tickets-right-{}", right.id);
        panel = panel.child(said(&right.line, t.text_secondary).key(key));
    }
    let open = prefs.folds.get(&repo);
    let around = Around {
        repo: &repo,
        local,
        pending,
        t: &t,
        dark,
    };
    // The page's `tickets.length ? queues : "no tickets"`: with every queue empty, the sentence stands
    // in place of the folds.
    if view.groups.iter().all(|g| g.rows.is_empty()) {
        return panel
            .child(theme::empty(NONE, "tickets-none", dark))
            .children(reminders_of(&view.reminders, &t, dark));
    }
    for (n, g) in view.groups.iter().enumerate() {
        // A group's line between Red, Yellow and Green, none above the first.
        if n > 0 {
            let key = format!("tickets-group-{}-rule", g.colour);
            panel = panel.child(theme::rule(theme::Rule::Group, dark).key(key));
        }
        let (fold_repo, colour) = (repo.clone(), g.colour.clone());
        let ink = accent(&theme::tokens(dark), &g.colour);
        // A fold holding the row in hand or the co-pilot's opens itself, and a press does not shut it.
        let held = held(g);
        let shows = held || open.is_some_and(|set| set.contains(&g.colour));
        let header = theme::control(row(), dark)
            .key(format!("tickets-fold-{}", g.colour))
            .ml(space::s3)
            .gap(space::s2)
            .center_y()
            .role("button")
            .expanded(shows)
            .child(
                icon(&glyphs::CHEVRON_DOWN, space::s4)
                    .key(format!("tickets-fold-{}-arrow", g.colour))
                    .rotate(if shows { 0.0 } else { -FRAC_PI_2 })
                    .color(ink),
            );
        let header = if held {
            header
        } else {
            header.on_press(move |s: &mut State| toggle(s, &fold_repo, &colour))
        };
        let header = header
            // deck.css `.ticket-queue > summary`: the label and its count in capitals, in the queue's pastel.
            .child(
                text(g.label.to_uppercase())
                    .key(format!("tickets-fold-{}-label", g.colour))
                    .font(type_::HEADER)
                    .color(ink),
            )
            .child(
                // In capitals as the label is, and wrapping beside it in a narrow side area.
                text(counted(&g.rows.len().to_string(), Some(g.waiting)).to_uppercase())
                    .key(format!("tickets-fold-{}-count", g.colour))
                    .font(type_::HEADER)
                    .color(ink)
                    .wrap()
                    .shrink()
                    .min_w(0.0),
            );
        let mut fold = col().gap(space::within).child(header);
        if shows {
            if g.rows.is_empty() {
                let key = format!("tickets-fold-{}-none", g.colour);
                fold = fold.child(said("none", t.text_secondary).key(key).ml(space::s3));
            }
            // deck.css `.tickets-list li`: a hairline between items, none after the last.
            let last = g.rows.len().saturating_sub(1);
            for (i, r) in g.rows.iter().enumerate() {
                fold = fold.child(ticket_row(r, &g.colour, &around));
                if i != last {
                    let key = format!("ticket-{}-rule", r.id);
                    fold = fold.child(theme::rule(theme::Rule::Item, dark).key(key));
                }
            }
        }
        panel = panel.child(fold);
    }
    panel.children(reminders_of(&view.reminders, &t, dark))
}
