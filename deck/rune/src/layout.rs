//! The screen's layout (spec 2, 5, 6d, 6e, 19): the left side as VS Code's side bar (DESIGN.md §4b),
//! the page's sideways word tabs, one per panel, beside one side area, where the open panels stack as boxes
//! of one width; then the centre column and the page's right edge (`regions::strip`). Which panes are open, the side area's
//! width and whether it is hidden are the window's prefs (A4), saved on a press and on a drag's
//! release, never once a frame.

use std::cell::RefCell;
use std::collections::HashMap;
use std::f32::consts::FRAC_PI_2;

use rune::{
    Cursor, Cx, Drag, El, Live, Phase, ScrollSpec, Transition, Tx, col, el, icon, region_with, row,
    text,
};
use rune_kit::glyphs;
use serde_json::Value;

use crate::app::{self, State};
use crate::client::Query;
use crate::prefs::Prefs;
use crate::regions::edge_tab::{self, EDGE, EdgeTab};
use crate::regions::{self, notifications::keep};
use crate::theme::{self, motion, size, space, type_};

/// The left edge's panels, top to bottom, as the page's rail: each one's name in the prefs and its label.
/// The side area stacks the open ones in the same order.
static PANELS: [(&str, &str); 7] = [
    ("notifications", "Notifications"),
    ("chat", "Chat"),
    ("status", "Status"),
    ("agents", "Agents"),
    ("tickets", "Tickets"),
    ("reports", "Closing reports"),
    ("handoffs", "Hand-offs"),
];

/// Open on a first start, before the user has opened or shut anything.
const OPEN_FIRST: [&str; 2] = ["chat", "status"];

/// In the open set once the user has toggled, so a set with every panel shut stays shut rather than
/// reading as a first start. A set saved before S20 without it (Notifications toggled on its own)
/// is read as the user left it, Chat and Status shut.
const SET: &str = "~";

/// The advance of one monospace glyph as a share of the font size, as the status columns take it.
pub(crate) const ADVANCE: f32 = 0.6;

/// The drag in hand: the side area's width as drawn at the press, which each move adds the
/// pointer's travel to, and the prefs' width and hidden flag then, which a cancel puts back.
#[derive(Debug, Default)]
pub struct Local {
    grab: Option<(f32, Option<f32>, bool)>,
    border: Option<Border>,
    /// Where each pane is drawn, which a border's press reads its heights from.
    places: Places,
}

/// Where elements are drawn, by a name of the caller's: written by each frame, read when a drag starts, so
/// no view run waits on a layout (rune-memory L8).
#[derive(Default)]
pub struct Places(RefCell<HashMap<String, Live<[f32; 4]>>>);

impl Places {
    /// What `El::drawn_rect_into` fills for `name`.
    pub fn at(&self, name: &str) -> Live<[f32; 4]> {
        let mut all = self.0.borrow_mut();
        let made = || Live::new([0.0; 4]);
        all.entry(name.into()).or_insert_with(made).clone()
    }

    /// `name`'s x, y, width and height as last drawn; none before its first frame.
    pub fn rect(&self, name: &str) -> Option<[f32; 4]> {
        let rect = self.0.borrow().get(name)?.get();
        (rect[3] > 0.0).then_some(rect)
    }
}

impl std::fmt::Debug for Places {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_set().entries(self.0.borrow().keys()).finish()
    }
}

/// A border's drag in hand: the two panes either side of it, their heights as drawn at the press,
/// and the heights the prefs held then, which a cancel puts back.
#[derive(Debug)]
struct Border {
    panes: [&'static str; 2],
    drawn: [f32; 2],
    kept: [Option<f32>; 2],
}

/// The strip along a pane's top that drags the border between it and the pane above.
const BORDER: f32 = space::s3;
/// What each open pane keeps however little room there is: the page's `.panel` `min-height`, 4 rem.
const PANE_MIN: f32 = 64.0;
/// A folded pane: its border strip, its heading and the same room under it.
const FOLDED: f32 = BORDER + size::pane_head + space::s3;

/// Whether `panel` is open: as the user left it, or Chat and Status on a first start.
pub fn is_open(prefs: &Prefs, panel: &str) -> bool {
    if prefs.open_panels.is_empty() {
        OPEN_FIRST.contains(&panel)
    } else {
        prefs.open_panels.contains(panel)
    }
}

/// A tab's press: shows `panel`'s pane, or shuts it if it shows, and saves the open set. On a
/// hidden side area it brings the area back with the pane in it, never shuts it unseen.
pub fn toggle(prefs: &mut Prefs, panel: &str) {
    if prefs.open_panels.is_empty() {
        prefs.open_panels.extend(OPEN_FIRST.map(String::from));
    }
    // Hidden: unhide and open, never remove. Shown: remove, or insert if it was not there.
    if std::mem::take(&mut prefs.side_hidden) || !prefs.open_panels.remove(panel) {
        prefs.open_panels.insert(panel.to_string());
    }
    prefs.open_panels.insert(SET.to_string());
    keep(prefs);
}

/// Whether `panel` is folded to its heading row; apart from whether it is open (QA h).
pub fn folded(prefs: &Prefs, panel: &str) -> bool {
    prefs.folded_panels.contains(panel)
}

/// Whether `panel`'s contents are on screen: open on the page in hand, not folded, and the side area not hidden.
pub fn is_shown(s: &State, panel: &str) -> bool {
    !s.prefs.side_hidden && open_here(s, panel) && !folded(&s.prefs, panel)
}

/// A heading's press: folds `panel` to its heading row, or unfolds it, and saves the prefs.
pub fn fold(prefs: &mut Prefs, panel: &str) {
    if !prefs.folded_panels.remove(panel) {
        prefs.folded_panels.insert(panel.to_string());
    }
    keep(prefs);
}

/// The side area's width while it shows: as the user left it, or the default.
pub fn side_width(prefs: &Prefs) -> f32 {
    prefs.side_width.unwrap_or(size::side_default)
}

/// Whether `panel` belongs to the page in hand: Chat, Tickets and Closing reports are one deck's, and a deck with
/// no session's chat and no thread of Create's has no Chat (`renderChat`, `deck/ui/render-rail.mjs`).
fn here(s: &State, panel: &str) -> bool {
    match panel {
        "chat" => on_deck(s) && !no_chat(s),
        "tickets" | "reports" => on_deck(s),
        _ => true,
    }
}

/// Whether the view in hand says its deck has nothing for Chat.
fn no_chat(s: &State) -> bool {
    let chat = s.view.regions.get("chat");
    chat.is_some_and(|chat| chat["id"].is_null()) && list(s, "chat", "threads").is_empty()
}

/// Whether `panel` is open on the page in hand; one left open on a deck's tab waits there (E11).
fn open_here(s: &State, panel: &str) -> bool {
    is_open(&s.prefs, panel) && here(s, panel)
}

/// Whether the side area shows: not dragged into hiding, and some pane open in it.
fn shown(s: &State) -> bool {
    !s.prefs.side_hidden && PANELS.iter().any(|p| open_here(s, p.0))
}

/// Sets the side area's width to `width`, the pointer's, with no step and no pull toward the
/// default, which is what made the old drag snap (6d). Below the minimum the area hides and keeps
/// the width it last had. Saved by the drag's release.
pub fn resize(prefs: &mut Prefs, width: f32) {
    prefs.side_hidden = width < size::side_min;
    if !prefs.side_hidden {
        prefs.side_width = Some(width);
    }
}

/// A region's list named `field`, empty when it has none.
fn list<'a>(s: &'a State, region: &str, field: &str) -> &'a [Value] {
    let region = s.view.regions.get(region);
    region
        .and_then(|r| r.get(field)?.as_array())
        .map_or(&[], Vec::as_slice)
}

fn id(one: &Value) -> &str {
    one["id"].as_str().unwrap_or_default()
}

/// The pilot's writes on an open thread.
fn writes(one: &Value) -> u32 {
    one["writes"].as_u64().unwrap_or(0) as u32
}

/// What a panel counts, as the page's rail does: the unseen notices and threads, the tickets, and
/// the closing reports still open and not hidden.
fn count(s: &State, panel: &str) -> usize {
    match panel {
        "notifications" => {
            let unseen = list(s, "notifications", "open")
                .iter()
                .filter(|one| regions::notifications::shown(&s.prefs, id(one), writes(one)));
            list(s, "notifications", "notices").len() + unseen.count()
        }
        "tickets" => list(s, "tickets", "groups")
            .iter()
            .filter_map(|g| g["rows"].as_array())
            .map(Vec::len)
            .sum(),
        "reports" => list(s, "reports", "reports")
            .iter()
            .filter(|one| one["open"] == true && regions::reports::shown(&s.prefs, id(one)))
            .count(),
        _ => 0,
    }
}

/// How many tickets wait on a step of the user's own (`waitingCount`, `deck/waiting.mjs`); one held only through
/// another ticket is not counted.
fn waiting(s: &State) -> usize {
    let groups = list(s, "tickets", "groups").iter();
    let rows = groups.filter_map(|g| g["rows"].as_array()).flatten();
    rows.filter(|row| row["waiting"]["own"] == true).count()
}

/// Whether a thread the user has seen was written on since.
fn written_since_seen(s: &State) -> bool {
    list(s, "notifications", "open").iter().any(|one| {
        s.prefs
            .seen
            .get(id(one))
            .is_some_and(|&seen| seen < writes(one))
    })
}

/// A pane's contents, built again only when what it shows changed (rune-memory L7): its regions' stamps, the
/// theme, for Chat and Status the minute their ages are measured from, for Chat its draft and whether the centre's thread is this
/// screen's, and the `Tracked` state it reads. Its handlers hold ids alone (L10), since nothing checks
/// those, but for the write count a thread was drawn with, which its region's stamp keeps current.
fn kept(s: &State, panel: &'static str, cx: &mut Cx<State>) -> El {
    if s.blind() {
        return el();
    }
    let chat = panel == "chat";
    let names = match panel {
        "chat" => ["chat", "thread"],
        "status" => ["status", "graph"],
        "handoffs" => ["handoffRate"; 2],
        other => [other; 2],
    };
    let key = (
        names.map(|name| s.view.regions.stamp(name)),
        cx.system_dark(),
        (chat || panel == "status").then(regions::queue::this_minute),
        chat.then_some(&s.regions.chat.draft),
        chat && s.view.screen == s.query.screen,
    );
    // The region's own name, which Rune gives a kept element and its check wants on a new one.
    let name = format!("panel-{panel}-kept");
    region_with(name.clone(), key, || {
        let kept = col().key(name.clone()).w_full().grow(1.0);
        kept.child(content(s, panel, cx))
    })
}

fn content(s: &State, panel: &str, cx: &mut Cx<State>) -> El {
    let none = Value::Null;
    let region = |name: &str| s.view.regions.get(name).unwrap_or(&none);
    let r = &s.regions;
    match panel {
        "notifications" => {
            let (n, pending) = (&r.notifications, &s.pending);
            regions::notifications::draw(region("notifications"), &s.prefs, n, pending, cx)
        }
        "chat" => {
            let thread = crate::app::centre_region(s, "thread");
            regions::chat::draw(region("chat"), &r.chat, &r.media, thread, cx)
        }
        "status" => {
            let graphs = regions::graph::sections(region("graph"), &r.graph, cx);
            col()
                .gap(space::between)
                .child(regions::status::draw(
                    region("status"),
                    graphs,
                    &r.status,
                    cx,
                ))
                .child(regions::graph::draw(region("graph"), &r.graph, cx))
        }
        "agents" => regions::agents::draw(region("agents"), &r.agents, cx),
        "tickets" => {
            regions::tickets::draw(region("tickets"), &r.tickets, &s.prefs, &s.pending, cx)
        }
        "handoffs" => regions::handoff_rate::draw(region("handoffRate"), cx),
        _ => regions::reports::draw(region("reports"), &s.prefs, cx),
    }
}

/// The drag on the side area's handle: the edge is the pointer's on every move, landed at once,
/// since a spring here is the lag the user named (6d); the width is saved once, on the release.
fn drag(s: &mut State, d: &Drag, tx: &mut Tx) {
    match d.phase {
        Phase::Down => {
            let drawn = if shown(s) {
                side_width(&s.prefs)
            } else {
                space::s0
            };
            s.layout.grab = Some((drawn, s.prefs.side_width, s.prefs.side_hidden));
        }
        Phase::Move => {
            tx.instant();
            if let Some((drawn, _, _)) = s.layout.grab {
                resize(&mut s.prefs, drawn + d.dx);
            }
        }
        Phase::Up => match s.layout.grab.take() {
            Some((_, width, hidden)) if d.cancelled() => {
                (s.prefs.side_width, s.prefs.side_hidden) = (width, hidden);
            }
            _ => keep(&s.prefs),
        },
    }
}

/// The drag on the border between two open panes (QA j): the pane above takes what the pane below
/// gives, each kept at `PANE_MIN` at least, on the pointer at every move; saved on the release.
fn border_drag(s: &mut State, panes: [&'static str; 2], d: &Drag, tx: &mut Tx) {
    let heights = &mut s.prefs.pane_heights;
    match d.phase {
        Phase::Down => {
            let kept = panes.map(|p| heights.get(p).copied());
            let drawn = panes.map(|p| s.layout.places.rect(p).map_or(space::s0, |[.., h]| h));
            s.layout.border = Some(Border { panes, drawn, kept });
        }
        Phase::Move => {
            tx.instant();
            if let Some(b) = &s.layout.border {
                let total = b.drawn[0] + b.drawn[1];
                if total >= 2.0 * PANE_MIN {
                    let above = (b.drawn[0] + d.dy).clamp(PANE_MIN, total - PANE_MIN);
                    heights.insert(b.panes[0].to_string(), above);
                    heights.insert(b.panes[1].to_string(), total - above);
                }
            }
        }
        Phase::Up => match s.layout.border.take() {
            Some(b) if d.cancelled() => {
                for (pane, kept) in b.panes.iter().zip(b.kept) {
                    match kept {
                        Some(h) => heights.insert(pane.to_string(), h),
                        None => heights.remove(*pane),
                    };
                }
            }
            _ => keep(&s.prefs),
        },
    }
}

/// The left edge's last entry, a page and no panel.
const ARCHIVE_LABEL: &str = "Archive";

/// Whether the page in hand is a deck's: one is chosen, or the view landed on the only live one.
fn on_deck(s: &State) -> bool {
    let tickets = s.view.regions.get("tickets");
    // The Overview's press asks for an empty `run` (`tabs::select`).
    let chosen = s.query.run.as_deref().is_some_and(|run| !run.is_empty());
    chosen || tickets.is_some_and(|t| t["repo"].is_string())
}

/// The left edge's entries for the page in hand, Rune's own last. Chat, Tickets and Closing reports are
/// one deck's, so the Overview lists none of them; the open set keeps them for the next deck (E11).
pub fn listed(s: &State) -> Vec<&'static str> {
    let panels = PANELS.iter().filter(|p| here(s, p.0)).map(|p| p.1);
    panels.chain([ARCHIVE_LABEL]).collect()
}

/// Archive's press: the archive screen, or from it the home screen of the scope it was left from.
fn archive_page(s: &mut State) {
    let screen = if s.query.screen == "archive" {
        "home"
    } else {
        "archive"
    };
    let query = Query {
        screen: screen.into(),
        id: None,
        ..s.query.clone()
    };
    app::go(s, query);
}

/// The least height `panel` takes in the column: none shut, its heading folded, else `PANE_MIN`.
fn floor(s: &State, panel: &str) -> f32 {
    match open_here(s, panel) {
        false => space::s0,
        true if folded(&s.prefs, panel) => FOLDED,
        true => PANE_MIN,
    }
}

/// One pane, a box as the page's `.panel`: a heading (chevron, title) over its contents, which scroll in it.
/// It is as tall as its contents, or as it was dragged, and gives way down to its `floor`. A shut pane stays
/// mounted at no height, so it springs open and shut; Tab and a reader skip it.
fn pane(
    s: &State,
    name: &'static str,
    label: &str,
    above: Option<&'static str>,
    cx: &mut Cx<State>,
) -> El {
    let dark = cx.system_dark();
    let t = theme::tokens(dark);
    let open = open_here(s, name);
    let is_folded = folded(&s.prefs, name);
    // The heading folds the pane to its own row and unfolds it (QA h); the tab opens and shuts it.
    let head = theme::control(row(), dark)
        .key(format!("panel-{name}-head"))
        .grow(1.0)
        .min_w(space::s0)
        .h(size::pane_head)
        .px(space::within)
        .gap(space::within)
        .center_y()
        .role("button")
        .label(label)
        .expanded(open && !is_folded)
        .on_press(move |s: &mut State| fold(&mut s.prefs, name))
        .child(
            icon(&glyphs::CHEVRON_DOWN, space::s5)
                .key(format!("panel-{name}-arrow"))
                .rotate(if is_folded { -FRAC_PI_2 } else { 0.0 })
                .color(t.quiet),
        )
        .child(
            theme::capitals(label, type_::BODY)
                .color(t.quiet)
                .truncate()
                .grow(1.0),
        );
    // The page's Add stands on the Tickets panel's title row, at its right.
    let add = (name == "tickets" && open && !is_folded).then(|| regions::tickets::add(s, dark));
    // It ends where the panel's contents do.
    let add = add
        .flatten()
        .map(|add| add.mr(space::pad - theme::RING_ROOM));
    let head = row().w_full().center_y().child(head).children(add);
    // The padding is inside the body, so a shut pane's body closes to nothing.
    let mut body = col()
        .key(format!("panel-{name}-body"))
        .w_full()
        .clip_soft(space::s0)
        .child(
            col()
                .w_full()
                // Never under its contents, and as tall as a body dragged taller, so what grows fills it.
                .grow(1.0)
                .padding(space::pad)
                // The pane's inset is taken off the sides, so the contents keep their place.
                .px(space::pad - theme::RING_ROOM)
                // A shut or folded pane shows nothing, so it builds nothing.
                .children((open && !is_folded).then(|| kept(s, name, cx))),
        );
    // The pane clips, so it insets its sides by `RING_ROOM` and its heading's ring draws whole (L4).
    let mut pane = col()
        .key(format!("panel-{name}"))
        .drawn_rect_into(&s.layout.places.at(name))
        .w_full()
        .px(theme::RING_ROOM)
        .clip_soft(space::s0);
    if !open {
        body = body.h(space::s0);
        pane = pane.h(space::s0);
    } else if is_folded {
        // Folded: the box and the heading stay, the body closes and takes no Tab stop.
        body = body.h(space::s0).inert().a11y_hidden();
        pane = pane.h(FOLDED);
    } else {
        body = body.shrink().min_h(space::s0).scroll(ScrollSpec {
            stick_bottom: false,
        });
        pane = pane.shrink().min_h(PANE_MIN);
        if let Some(&h) = s.prefs.pane_heights.get(name) {
            // Dragged to a height (QA j): the body takes what the heading leaves.
            pane = pane.h(h);
            body = body.grow(1.0);
        }
    }
    let mut border = el().key(format!("panel-{name}-border")).w_full().h(BORDER);
    // A folded pane is its heading's height, so a border beside one does not drag.
    if let Some(above) = above.filter(|&above| !is_folded && !folded(&s.prefs, above)) {
        border = border
            .role("separator")
            .label(format!("Resize {label}"))
            .cursor(Cursor::ResizeRow)
            .drag_threshold(space::s0)
            .on_drag(move |s: &mut State, d: &mut Drag, tx: &mut Tx| {
                border_drag(s, [above, name], d, tx)
            });
    }
    pane = pane.child(border).child(head).child(body);
    if open {
        pane.border_sides([1.0; 4], t.rule)
    } else {
        pane.inert().a11y_hidden()
    }
}

/// The panes as one column (`deck/ui/js/layout.mjs` `stack`): each takes its contents' height until only
/// the floors of the ones below it are left. A pane and the rest of the column under it share each level's
/// height, the rest never under its floors, so the pane alone gives way.
fn stack(s: &State, cx: &mut Cx<State>) -> El {
    // The open pane above the one being drawn, which its border resizes with it.
    let mut above: Option<&'static str> = None;
    let mut panes = Vec::new();
    for (name, label) in PANELS {
        panes.push((name, pane(s, name, label, above, cx)));
        if open_here(s, name) {
            above = Some(name);
        }
    }
    let mut floors = space::s0;
    let mut below: Option<El> = None;
    for (name, pane) in panes.into_iter().rev() {
        let rest = below.map(|rest| rest.grow(1.0).min_h(floors));
        floors += floor(s, name);
        let level = col().key(format!("stack-{name}")).w_full();
        below = Some(level.child(pane).children(rest));
    }
    // The whole column fills the side area, which scrolls only when the floors do not fit in it either.
    col()
        .w_full()
        .h_full()
        .min_h(floors)
        .children(below.map(|all| all.grow(1.0).min_h(floors)))
}

/// The room for the page's name, from the title bar down to the edge's first tab.
const NAME: f32 = edge_tab::TOP + space::pad - theme::RING_ROOM;

/// `column` under the page's name, which it scrolls clear of; its first box starts at `edge_tab::TOP`.
fn under_name(column: El) -> El {
    col()
        .h_full()
        .pt(edge_tab::TOP - theme::RING_ROOM)
        .child(column.grow(1.0).min_h(space::s0).pt(theme::RING_ROOM))
}

/// The left side: the page's name, then the word tabs, then the side area of one width with the open panes stacked in it. The
/// handle on the area's inner edge shows only on hover and stays when the area hides, so the area can be
/// dragged back out.
fn left_side(s: &State, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let shown = shown(s);
    let width = if shown {
        side_width(&s.prefs)
    } else {
        space::s0
    };
    let mut edge = col()
        .key("edge-left")
        .w(EDGE)
        .px(theme::RING_ROOM)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .scroll_margin(theme::RING_ROOM);
    for (name, label) in PANELS.into_iter().filter(|p| here(s, p.0)) {
        let n = count(s, name);
        let notifications = name == "notifications";
        let on = !s.prefs.side_hidden && is_open(&s.prefs, name);
        let tab = EdgeTab {
            key: &format!("edge-{name}"),
            label,
            count: (n > 0 || notifications).then_some(n),
            waiting: (name == "tickets").then(|| waiting(s)),
            news: notifications && !on && written_since_seen(s),
            on,
        };
        let press = move |s: &mut State| toggle(&mut s.prefs, name);
        edge = edge.child(edge_tab::draw(&tab, press, dark));
    }
    // The last entry, Archive: a page, not a panel, so its press goes to the archive screen (and back on
    // a second). Filled while that screen is up.
    let archive = EdgeTab {
        key: "edge-archive",
        label: ARCHIVE_LABEL,
        count: None,
        waiting: None,
        news: false,
        on: s.query.screen == "archive",
    };
    // Padding is no part of what scrolls, so the last ring's room is an element.
    edge = edge
        .child(edge_tab::draw(&archive, archive_page, dark))
        .child(el().h(theme::RING_ROOM));
    let mut side = col()
        .key("side")
        .w(width)
        // Clear of the window's foot; its first box is level with the first tab, as the page's panels are.
        .pb(space::between)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .clip_soft(space::s0)
        .motion(motion::panel)
        .child(stack(s, cx));
    if !shown {
        side = side.inert().a11y_hidden();
    }
    let handle = el()
        .key("side-handle")
        .role("separator")
        .label("Resize the side area")
        .w(size::handle)
        .h_full()
        .pin(
            Some(EDGE + width - size::handle / 2.0),
            Some(space::s0),
            None,
            Some(space::s0),
        )
        .hover(theme::tokens(dark).rule)
        .cursor(Cursor::ResizeColumn)
        .transition(Transition::none())
        .drag_threshold(space::s0)
        .on_drag(|s: &mut State, d: &mut Drag, tx: &mut Tx| drag(s, d, tx));
    // The page's name over the edge and its panels, the way to the Overview from any page (deck.css `h1`).
    let name = theme::control(row(), dark)
        .key("brand")
        .role("link")
        .label("Pilot deck")
        .pin(Some(theme::RING_ROOM), Some(-space::pad), None, None)
        .h(NAME)
        .min_w(EDGE + width - 2.0 * theme::RING_ROOM)
        .px(space::s3)
        .center_y()
        .justify_center()
        .on_press(|s: &mut State| regions::tabs::select(s, None))
        .child(
            text("PILOT DECK")
                .font(type_::TITLE.tracking(0.06 * type_::TITLE.size))
                .color(theme::tokens(dark).text),
        );
    row()
        .key("strip-left")
        .h_full()
        .child(name)
        .child(under_name(edge))
        .child(under_name(side))
        .child(handle)
}

/// The window: the title bar, then under it the left side, the centre column and the right edge; a file in
/// front (deck-media S17) over them while it is open.
pub fn strips(s: &State, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let surface = theme::roles(dark);
    // The caption buttons Rune draws over the band's trailing edge take the text colour.
    cx.caption_color(surface.on_surface);
    let left = left_side(s, cx);
    // A thread's page has the toggle alone (`deck/ui/render-pages.mjs`).
    let alone = serde_json::json!({ "all": s.query.all });
    let strip = match s.view.regions.get("strip") {
        Some(_) if s.query.screen == "thread" => &alone,
        Some(strip) => strip,
        None => &Value::Null,
    };
    let right = regions::strip::draw(strip, &s.regions.strip, &s.pending, cx);
    // The window's own buttons and the place to drag it by, no more (rune-web-parity A11): a press anywhere on
    // it but the caption buttons moves the window, a double press maximises it, and a right press opens the
    // window menu.
    let titlebar = el()
        .key("titlebar")
        .w_full()
        .h(size::titlebar)
        .fill(surface.surface)
        .window_drag();
    let content = row()
        .key("content")
        .w_full()
        .grow(1.0)
        .min_h(space::s0)
        // The word tabs meet the window's two edges.
        .pt(space::pad)
        .child(left)
        // The centre is held to the window (min_h 0): its one viewport (`app::center`) scrolls between the
        // page's header and a thread's reply box. An outer scroll here would unbound that viewport.
        .child(
            app::center(s, cx)
                .key("centre")
                .ml(space::panels)
                // With no panel beside the edge, the page's name reaches over the centre: it starts under it.
                .pt(if shown(s) { space::s0 } else { edge_tab::TOP })
                .grow(1.0)
                .min_w(space::s0)
                .min_h(space::s0),
        )
        .child(right);
    app::mouse_nav(col().w_full().h_full())
        .fill(surface.surface)
        .child(titlebar)
        .child(content)
        .children(regions::viewer::draw(s, cx))
}
