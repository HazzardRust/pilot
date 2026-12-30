//! The screen's layout (spec 2, 5, 6d, 6e, 19): the left side as VS Code's side bar (DESIGN.md §4b),
//! an icon bar with one icon per panel beside one side area, where the open panels stack as panes
//! of one width; then the centre column, which runs to the window's right edge (the strip is the
//! ⋯ menu's, rune-polish S7). Which panes are open, the side area's
//! width and whether it is hidden are the window's prefs (A4), saved on a press and on a drag's
//! release, never once a frame.

use std::cell::RefCell;
use std::collections::HashMap;
use std::f32::consts::FRAC_PI_2;

use rune::tok;
use rune::{
    Align, Cursor, Cx, Drag, El, Icon, Live, Phase, ScrollSpec, Transition, Tx, col, el, icon,
    region_with, row, text,
};
use rune_kit::glyphs;
use serde_json::Value;

use crate::app::{self, State};
use crate::client::Query;
use crate::prefs::Prefs;
use crate::regions::edge_tab::{self, EDGE, EdgeTab};
use crate::regions::{self, notifications::keep};
use crate::theme::{self, Rule, motion, size, space, type_};

/// An icon drawn in the deck's own line, 24 units square, in the colour `icon` tints it.
macro_rules! line_icon {
    ($name:literal, $body:literal) => {
        Icon {
            name: $name,
            view: 24.0,
            body: concat!(
                r#"<g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">"#,
                $body,
                "</g>"
            ),
        }
    };
}

static BELL: Icon = line_icon!(
    "deck-notifications",
    r#"<path d="M6 17v-6a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21.5h4"/>"#
);
static BUBBLE: Icon = line_icon!("deck-chat", r#"<path d="M4 5h16v11H9.5L5 20v-4H4z"/>"#);
/// Status as a stemmed graph: two commits on a stem and a branch joining it (the user's feedback 5).
static GRAPH: Icon = line_icon!(
    "deck-status",
    r#"<circle cx="7" cy="5.5" r="2"/><circle cx="7" cy="18.5" r="2"/><circle cx="17" cy="8" r="2"/><path d="M7 7.5v9M17 10c0 4-10 2.5-10 6.5"/>"#
);
static PERSON: Icon = line_icon!(
    "deck-agents",
    r#"<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5"/>"#
);
static TICKET: Icon = line_icon!(
    "deck-tickets",
    r#"<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z"/><path d="M15 8v2M15 11.5v1M15 14v2"/>"#
);
static REPORT: Icon = line_icon!(
    "deck-reports",
    r#"<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>"#
);

static ARCHIVE: Icon = line_icon!(
    "deck-archive",
    r#"<path d="M3 4h18v4H3z"/><path d="M5 8v12h14V8"/><path d="M10 12h4"/>"#
);
/// Hand-offs as two arrows passing each other: one session handing to the next (handoff-rate S1).
static HANDOFFS: Icon = line_icon!(
    "deck-handoffs",
    r#"<path d="M4 8h15M15 4l4 4-4 4"/><path d="M20 16H5M9 12l-4 4 4 4"/>"#
);

/// The icon bar, top to bottom, as the page's rail: each panel's name in the prefs, its label and
/// its icon. The side area stacks the open ones in the same order.
static PANELS: [(&str, &str, &Icon); 7] = [
    ("notifications", "Notifications", &BELL),
    ("chat", "Chat", &BUBBLE),
    ("status", "Status", &GRAPH),
    ("agents", "Agents", &PERSON),
    ("tickets", "Tickets", &TICKET),
    ("reports", "Closing reports", &REPORT),
    ("handoffs", "Hand-offs", &HANDOFFS),
];

/// Open on a first start, before the user has opened or shut anything.
const OPEN_FIRST: [&str; 2] = ["chat", "status"];

/// In the open set once the user has toggled, so a set with every panel shut stays shut rather than
/// reading as a first start. A set saved before S20 without it (Notifications toggled on its own)
/// is read as the user left it, Chat and Status shut.
const SET: &str = "~";

/// A count, in `ch` of the deck's monospace: room for `999+`, so a count gaining a digit moves
/// nothing.
const COUNT_CH: f32 = 4.0;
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

/// The room a pane's border takes: the 1 px rule and the space under it.
const BORDER: f32 = 1.0 + space::s3;
/// The least a dragged pane keeps: its border, its heading and one row.
const PANE_MIN: f32 = BORDER + size::pane_head + size::row;

/// Whether `panel` is open: as the user left it, or Chat and Status on a first start.
pub fn is_open(prefs: &Prefs, panel: &str) -> bool {
    if prefs.open_panels.is_empty() {
        OPEN_FIRST.contains(&panel)
    } else {
        prefs.open_panels.contains(panel)
    }
}

/// An icon's press: shows `panel`'s pane, or shuts it if it shows, and saves the open set. On a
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

/// Whether `panel`'s contents are on screen: open, not folded, and the side area not hidden.
pub fn is_shown(prefs: &Prefs, panel: &str) -> bool {
    !prefs.side_hidden && is_open(prefs, panel) && !folded(prefs, panel)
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

/// Whether the side area shows: not dragged into hiding, and some pane open in it.
fn shown(prefs: &Prefs) -> bool {
    !prefs.side_hidden && PANELS.iter().any(|p| is_open(prefs, p.0))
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

/// A count as a pill: a fixed cell on one line, `999+` past 999 and blank at 0, so a count gaining
/// a digit moves no label, no pane and no icon (6e). Neutral, never a hue: a count is not a state.
pub fn count_cell(count: usize, dark: bool) -> El {
    let shown = match count {
        0 => String::new(),
        1..=999 => count.to_string(),
        _ => "999+".to_string(),
    };
    let pill = el()
        .w(COUNT_CH * type_::CAPTION.size * ADVANCE + 2.0 * space::within)
        .h(size::badge)
        .center()
        .radius(theme::radius::pill(size::badge));
    let pill = if count == 0 {
        pill
    } else {
        pill.fill(theme::tokens(dark).rule)
    };
    pill.child(
        text(shown)
            .font(type_::CAPTION.mono())
            .color(theme::roles(dark).on_surface)
            .align(Align::Center)
            .truncate(),
    )
}

/// What a panel counts, as the page's rail does: the unseen notices and threads, the tickets, and
/// the closing reports not hidden.
fn count(s: &State, panel: &str) -> usize {
    let list = |region: &str, field: &str| {
        s.view
            .regions
            .get(region)
            .and_then(|r| r.get(field))
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or_default()
    };
    let id = |one: &Value| {
        one.get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    match panel {
        "notifications" => {
            let writes =
                |one: &Value| one.get("writes").and_then(Value::as_u64).unwrap_or(0) as u32;
            let unseen = list("notifications", "open")
                .iter()
                .filter(|one| regions::notifications::shown(&s.prefs, &id(one), writes(one)));
            list("notifications", "notices").len() + unseen.count()
        }
        "tickets" => list("tickets", "groups")
            .iter()
            .filter_map(|g| g.get("rows").and_then(Value::as_array))
            .map(Vec::len)
            .sum(),
        "reports" => list("reports", "reports")
            .iter()
            .filter(|one| regions::reports::shown(&s.prefs, &id(one)))
            .count(),
        _ => 0,
    }
}

/// A pane's contents, built again only when what it shows changed (rune-memory L7): its regions' stamps, the
/// theme, for Chat the minute its ages are measured from, its draft and whether the centre's thread is this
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
        chat.then(|| (regions::queue::this_minute(), &s.regions.chat.draft)),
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
        "status" => col()
            .gap(space::between)
            .child(regions::status::draw(region("status"), &r.status, cx))
            .child(regions::graph::draw(region("graph"), &r.graph, cx)),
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
            let drawn = if shown(&s.prefs) {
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

/// One icon of the icon bar: its label on hover and to a reader, the 4 px primary bar on its left
/// while `active` (its pane shows, or its page is up), and its count as a pill on its corner, out of
/// the flow.
fn icon_item(
    s: &State,
    (name, label, glyph): (&'static str, &str, &'static Icon),
    active: bool,
    press: impl Fn(&mut State) + 'static,
    dark: bool,
) -> El {
    let t = tok::theme(dark);
    let mut item = theme::control(el(), dark)
        .key(format!("icon-{name}"))
        // As wide as the bar leaves inside its `RING_ROOM` inset, so the ring clears the window's edge.
        .size(size::icon_bar - 2.0 * theme::RING_ROOM, size::icon_bar)
        .center()
        .role("button")
        .label(label)
        .help(label)
        .expanded(active)
        .on_press(press)
        .child(
            icon(glyph, size::icon)
                .key(format!("icon-{name}-glyph"))
                .color(if active { t.text } else { t.text_secondary }),
        );
    if active {
        item = item.child(
            el().key(format!("icon-{name}-marker"))
                .w(space::s2)
                .h_full()
                // Out over the bar's inset, so it stays flush with the window's edge.
                .pin(
                    Some(-theme::RING_ROOM),
                    Some(space::s0),
                    None,
                    Some(space::s0),
                )
                .fill(theme::roles(dark).primary),
        );
    }
    let count = count(s, name);
    if count > 0 {
        item = item.child(
            icon_badge(count, dark)
                .key(format!("icon-{name}-count"))
                // `s2` in from the bar's corner, as before the bar inset its items.
                .pin(
                    None,
                    Some(space::s2),
                    Some(space::s2 - theme::RING_ROOM),
                    None,
                ),
        );
    }
    item
}

/// The left edge's last entry, a page and no panel.
const ARCHIVE_LABEL: &str = "Archive";
/// Where the edge starts under the content row's top, so that it is 4 rem down the window.
const EDGE_TOP: f32 = 64.0 - size::titlebar - 1.0 - space::pad;

/// Whether the page in hand is a deck's: one is chosen, or the view landed on the only live one.
fn on_deck(s: &State) -> bool {
    let tickets = s.view.regions.get("tickets");
    s.query.run.is_some() || tickets.is_some_and(|t| t["repo"].is_string())
}

/// The left edge's entries for the page in hand, Rune's own last. Chat, Tickets and Closing reports are
/// one deck's, so the Overview lists none of them; the open set keeps them for the next deck (E11).
pub fn listed(s: &State) -> Vec<&'static str> {
    let deck = on_deck(s);
    let here = |p: &&(&str, &str, _)| deck || !matches!(p.0, "chat" | "tickets" | "reports");
    let panels = PANELS.iter().filter(here).map(|p| p.1);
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

/// An icon's count: a solid badge as wide as its digits on the icon's top-right corner, so it
/// covers no more of the glyph than that corner. Out of the flow, so its width moves nothing (6e).
fn icon_badge(count: usize, dark: bool) -> El {
    let r = theme::roles(dark);
    let shown = if count > 999 {
        "999+".to_string()
    } else {
        count.to_string()
    };
    el().h(size::badge)
        .min_w(size::badge)
        .px(space::s2)
        .center()
        .radius(theme::radius::pill(size::badge))
        .fill(r.on_surface)
        .child(
            text(shown)
                .font(type_::CAPTION.mono())
                .color(r.surface)
                .align(Align::Center),
        )
}

/// One pane: a 22 px header (chevron, title, count) over its contents. A shut pane
/// stays mounted at no height, so it springs open and shut; Tab and a reader skip it.
fn pane(
    s: &State,
    name: &'static str,
    label: &str,
    above: Option<&'static str>,
    cx: &mut Cx<State>,
) -> El {
    let dark = cx.system_dark();
    let t = tok::theme(dark);
    let open = is_open(&s.prefs, name);
    let is_folded = folded(&s.prefs, name);
    // The heading folds the pane to its own row and unfolds it (QA h); the icon opens and shuts it.
    let head = theme::control(row(), dark)
        .key(format!("panel-{name}-head"))
        .w_full()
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
                .color(t.text),
        )
        .child(
            text(label.to_uppercase())
                .font(type_::HEADER)
                .color(t.text)
                .truncate()
                .grow(1.0),
        )
        .child(count_cell(count(s, name), dark).key(format!("panel-{name}-count")));
    // As tall as its contents (QA e): the side area scrolls, not each pane. The padding is inside
    // the body, so a shut pane's body closes to nothing.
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
        // Folded: the rule and the heading stay, the body closes and takes no Tab stop.
        body = body.h(space::s0).inert().a11y_hidden();
    } else if let Some(&h) = s.prefs.pane_heights.get(name) {
        // Dragged to a height (QA j): the body takes what the heading leaves and scrolls.
        // Rounded up to a 64th: a height a rounding error short of the contents leaves the body room
        // to scroll that shows nothing, and it takes the side area's wheel. A whole point would move
        // the border off the pointer.
        pane = pane.h((h * 64.0).ceil() / 64.0);
        body = body.grow(1.0).min_h(space::s0).scroll(ScrollSpec {
            stick_bottom: false,
        });
    }
    // A pane's line over every pane, the first's included (the user, 2026-11-20). Between two
    // panes it and the room under it are the border that resizes the pane and the one above it.
    let mut border = col()
        .key(format!("panel-{name}-border"))
        .w_full()
        .pb(space::s3)
        .child(theme::rule(Rule::Pane, dark).key(format!("panel-{name}-rule")));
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
    pane = pane.child(border);
    pane = pane.child(head).child(body);
    if open {
        pane
    } else {
        pane.inert().a11y_hidden()
    }
}

/// The left side: the icon bar, then the side area of one width with the open panes stacked in
/// it, then the 1 px rule to the body. The handle on the area's inner edge shows only on hover and
/// stays when the area hides, so the area can be dragged back out.
fn left_side(s: &State, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let shown = shown(&s.prefs);
    let width = if shown {
        side_width(&s.prefs)
    } else {
        space::s0
    };
    // The page's rail starts 4 rem down the window (deck.css `--strip-top`), a multiple of 4 that keeps
    // the turned words on whole pixels (`edge_tab`).
    let mut bar = col()
        .key("edge-left")
        .w(EDGE + theme::RING_ROOM)
        .h_full()
        .min_h(space::s0)
        .px(theme::RING_ROOM)
        .pt(EDGE_TOP)
        .pb(theme::RING_ROOM)
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    let entries = listed(s);
    for &(name, label, _) in PANELS.iter().filter(|p| entries.contains(&p.1)) {
        let n = count(s, name);
        let tab = EdgeTab {
            key: &format!("edge-{name}"),
            label,
            count: (n > 0 || name == "notifications").then_some(n),
            news: false,
            on: !s.prefs.side_hidden && is_open(&s.prefs, name),
        };
        let press = move |s: &mut State| toggle(&mut s.prefs, name);
        bar = bar.child(edge_tab::draw(&tab, press, dark));
    }
    // The last entry, Archive: a page, not a panel, so its press goes to the archive screen (and back on
    // a second). Filled while that screen is up.
    let archive = EdgeTab {
        key: "edge-archive",
        label: ARCHIVE_LABEL,
        count: None,
        news: false,
        on: s.query.screen == "archive",
    };
    bar = bar.child(edge_tab::draw(&archive, archive_page, dark));
    // The open pane above the one being drawn, which its border resizes with it.
    let mut above: Option<&'static str> = None;
    // Panes take their contents' height and the area scrolls past the last; room left over stays
    // below it (QA e).
    let mut side = col()
        .key("side")
        .w(width)
        .h_full()
        .min_h(space::s0)
        // The first pane's line and the room under it sit in the top inset, so its heading
        // still starts level with the centre header.
        .pt(space::s7 - 1.0 - space::s3)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .clip_soft(space::s0)
        .motion(motion::panel);
    for (name, label, _) in &PANELS {
        side = side.child(pane(s, name, label, above, cx));
        if is_open(&s.prefs, name) {
            above = Some(*name);
        }
    }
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
            Some(EDGE + theme::RING_ROOM + width - size::handle / 2.0),
            Some(space::s0),
            None,
            Some(space::s0),
        )
        .hover(theme::tokens(dark).rule)
        .cursor(Cursor::ResizeColumn)
        .transition(Transition::none())
        .drag_threshold(space::s0)
        .on_drag(|s: &mut State, d: &mut Drag, tx: &mut Tx| drag(s, d, tx));
    row()
        .key("strip-left")
        .h_full()
        .child(bar)
        .child(side)
        .child(theme::separator_vertical(dark))
        .child(handle)
}

/// The window: the title bar, then under it the left side and the centre column; the ⋯ menu, or a
/// file in front (deck-media S17), over them while it is open.
pub fn strips(s: &State, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let t = tok::theme(dark);
    let surface = theme::roles(dark);
    // The caption buttons Rune draws over the band's trailing edge take the text colour.
    cx.caption_color(surface.on_surface);
    let left = left_side(s, cx);
    let none = Value::Null;
    let strip = s.view.regions.get("strip").unwrap_or(&none);
    // The title bar (`app::app`): a press anywhere on it but the caption buttons moves the window,
    // a double press maximises it, and a right press opens the window menu. It carries a small
    // wordmark and the usage readout (the user, 2026-11-21), neither of which takes a press.
    let mut titlebar = row()
        .key("titlebar")
        .w_full()
        .h(size::titlebar)
        .items_center()
        .gap(space::between)
        .pl(space::pad)
        .fill(surface.surface)
        .window_drag()
        .child(
            rune::text("PILOT DECK")
                .key("brand")
                .font(type_::CAPTION)
                .color(theme::tokens(dark).quiet),
        );
    if !s.blind() {
        let usage = s.view.regions.get("usage").unwrap_or(&none);
        titlebar = titlebar.child(regions::usage::draw(usage, &s.regions.usage, cx));
    }
    let content = row()
        .key("content")
        .w_full()
        .grow(1.0)
        .min_h(space::s0)
        .padding(space::between)
        .pt(space::pad)
        // The icon bar meets the window's left edge, so its selected bar is flush with it.
        .pl(space::s0)
        .gap(space::panels)
        .child(left)
        // The centre is held to the window (min_h 0) and its body is the one viewport
        // (`app::center`), holding thread and reply, so Reply stays reachable under a tall thread
        // or a reply holding a table (QA at 1280 × 800, reply-markdown). An outer scroll here
        // would unbound that viewport and lose its stick-to-bottom.
        .child(
            app::center(s, cx)
                .key("centre")
                .grow(1.0)
                .min_w(space::s0)
                .min_h(space::s0),
        );
    let root = app::mouse_nav(col().w_full().h_full())
        .fill(t.bg)
        .child(titlebar)
        .child(theme::separator(dark))
        .child(content);
    // The ⋯ menu (rune-polish S7) is no column: an overlay at the root, after ⋯, over the centre.
    root.children(regions::strip::draw(
        strip,
        &s.regions.strip,
        &s.pending,
        cx,
    ))
    .children(regions::viewer::draw(s, cx))
}
