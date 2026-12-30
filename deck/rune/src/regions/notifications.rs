//! The Notifications panel, as the page's (`renderNotifications`, `deck/ui/js/notifications.mjs`):
//! under the layout's header and count of what the user has not seen, the closed threads' notices, each
//! with a × that clears it on the deck; then every open thread the user has not seen since the pilot
//! last wrote on it, each with a × that marks it seen. Mark all seen does both. What was seen is the
//! window's prefs (A4), kept against the pilot's write count so a new word shows the thread again.

use std::collections::BTreeMap;
use std::rc::Rc;

use crate::theme::type_;
use rune::tok;
use rune::{Color, Cx, El, GrowthSpec, Span, Tracked, col, rich, row, text};
use serde::Deserialize;
use serde_json::Value;

use super::queue::chip;
use super::underlined;
use crate::act::{self, Pending};
use crate::act_deck::DeckAction;
use crate::app::{State, go};
use crate::client::Query;
use crate::prefs::{self, Prefs};
use crate::theme::{self, size, space};

/// The `act::send` key of a notice's ×, before its id; Mark all seen's is `CLEAR_ALL`.
const CLEAR: &str = "clear-notice-";
const CLEAR_ALL: &str = "clear-notices";

/// What the page calls the × that takes a row off its panel and leaves the thread as it is.
pub(crate) const OFF: &str = "Take this off the panel";

/// The deck's refusals of this panel's writes, by the key each was sent under.
#[derive(Debug, Default)]
pub struct Local {
    pub refused: BTreeMap<String, String>,
}

#[derive(Debug, Deserialize)]
struct Notice {
    id: String,
    title: String,
    /// The ticket's name inside the title, set off from it.
    #[serde(default, rename = "setOff")]
    set_off: Option<String>,
    /// The closed thread's kind and its resolution's first line, quiet either side of the title.
    #[serde(default)]
    kind: String,
    #[serde(default)]
    resolution: String,
}

/// `kind · title · resolution`, or an open thread's `title · deck`, as one line, the title in `ink` and the rest in `quiet`, as the page's
/// `.notice` sets its `.who` spans off the link. A part the view left empty is left out with its dot.
fn notice_text(
    kind: &str,
    title: &str,
    set_off: Option<&str>,
    resolution: &str,
    ink: Color,
    quiet: Color,
) -> El {
    let before = if kind.is_empty() {
        String::new()
    } else {
        format!("{kind} · ")
    };
    let after = if resolution.is_empty() {
        String::new()
    } else {
        format!(" · {resolution}")
    };
    let line = format!("{before}{title}{after}");
    let (start, end) = (before.len(), before.len() + title.len());
    let mut spans: Vec<Span> = vec![
        Span::new(0, start).color(quiet),
        Span::new(start, end).color(ink).underline(ink),
        Span::new(end, line.len()).color(quiet),
    ]
    .into_iter()
    .filter(|span| span.start < span.end)
    .collect();
    if let Some((from, name)) = set_off.and_then(|name| Some((title.rfind(name)?, name))) {
        let from = start + from;
        spans.extend(chip(&line, from..from + name.len(), ink));
    }
    rich(line, spans)
}

#[derive(Debug, Deserialize)]
struct Open {
    id: String,
    title: String,
    /// The ticket's name inside the title, set off from it.
    #[serde(default, rename = "setOff")]
    set_off: Option<String>,
    writes: u32,
    /// The name of the tab the thread's repository is, empty when it names none.
    #[serde(default)]
    tab: String,
}

#[derive(Debug, Default, Deserialize)]
struct Notifications {
    #[serde(default)]
    notices: Vec<Notice>,
    #[serde(default)]
    open: Vec<Open>,
}

/// Whether an open thread is listed: never seen, or the pilot has written on it since.
pub fn shown(prefs: &Prefs, id: &str, writes: u32) -> bool {
    prefs.seen.get(id).is_none_or(|&seen| seen < writes)
}

/// Marks a thread seen at `writes`, a count of the pilot's writes on it.
pub fn mark_seen(prefs: &mut Prefs, id: &str, writes: u32) {
    prefs.seen.insert(id.to_string(), writes);
}

/// Marks the open thread `id` seen at what the pilot has written on it, as the page does on its screen: it leaves
/// the list until the pilot writes on it again. Called when a thread opens and on each view that lands on it.
pub fn seen(s: &mut State, id: &str) {
    let writes = find(s, "open", id).and_then(|one| Open::deserialize(one).ok());
    if let Some(one) = writes.filter(|one| shown(&s.prefs, id, one.writes)) {
        mark_seen(&mut s.prefs, id, one.writes);
        keep(&s.prefs);
    }
}

/// Keeps the prefs on disk; a write that fails says so and leaves the window's copy, which is still
/// right for this session.
pub(crate) fn keep(prefs: &Prefs) {
    let saved = prefs::dir()
        .ok_or_else(|| std::io::Error::other("no home directory"))
        .and_then(|dir| prefs.save(&dir));
    if let Err(err) = saved {
        eprintln!("pilot-deck: prefs not saved: {err}");
    }
}

/// Sends a notice write under `key`; the live reader brings the view without the notice back, and a
/// refusal comes back through `answered`.
fn clear(s: &mut State, key: &str, action: DeckAction) {
    s.regions.notifications.refused.remove(key);
    act::send(&mut s.pending, key, action);
}

/// A notice write answered: a refusal's words go under the control that sent it.
pub fn answered(n: &mut Tracked<Local>, key: &str, refused: Option<String>) {
    let ours = key == CLEAR_ALL || key.starts_with(CLEAR);
    if let (true, Some(reason)) = (ours, refused) {
        n.refused.insert(key.into(), reason);
    }
}

/// A refusal under a control, when it has one.
fn refusal(panel: El, local: &Local, sent: &str, key: String, ink: Color, dark: bool) -> El {
    match local.refused.get(sent) {
        Some(reason) => panel.child(theme::content(
            text(reason).key(key).font(type_::BODY).color(ink).wrap(),
            dark,
        )),
        None => panel,
    }
}

/// Opens a listed thread, as its link on the page does.
pub(crate) fn open_thread(s: &mut State, id: &str) {
    let query = Query {
        screen: "thread".into(),
        id: Some(id.to_string()),
        ..s.query.clone()
    };
    go(s, query);
}

/// Whether side pane `region` still names thread or ticket `id`, itself or as a link to its page. Asked when
/// a row is pressed: one whose item has gone since it was drawn does nothing (rune-memory L10).
pub(crate) fn names(s: &State, region: &str, id: &str) -> bool {
    fn within(v: &Value, id: &str) -> bool {
        match v {
            Value::String(said) => said.strip_prefix("/thread/").unwrap_or(said) == id,
            Value::Array(all) => all.iter().any(|v| within(v, id)),
            Value::Object(all) => all.values().any(|v| within(v, id)),
            _ => false,
        }
    }
    s.view.regions.get(region).is_some_and(|v| within(v, id))
}

/// Opens thread `id` from side pane `region`, if the pane still names it.
pub(crate) fn open_from(s: &mut State, region: &str, id: &str) {
    if names(s, region, id) {
        open_thread(s, id);
    }
}

/// One row: the title, which opens the thread, and its ×, which is named `cross`, runs `drop` and is drawn
/// disabled while `sent`.
fn line(
    key: String,
    title: El,
    id: &str,
    dark: bool,
    sent: bool,
    cross: &str,
    drop: impl Fn(&mut State) + 'static,
) -> El {
    let t = tok::theme(dark);
    let to = id.to_string();
    let clear = format!("{key}-clear");
    // A list row's height as its least, so a wrapped title grows it.
    row()
        .w_full()
        .min_h(size::row)
        .pl(space::s3)
        .pr(space::s4)
        .items_center()
        .key(key)
        .gap(space::within)
        .child(
            theme::control(title, dark)
                .font(type_::BODY)
                .color(t.text)
                .role("link")
                // deck.css `.notice` wraps, so a long title never hides its " · <tab>" (spec 2).
                .wrap()
                .grow(1.0)
                .min_w(0.0)
                .on_press(move |s: &mut State| open_from(s, "notifications", &to)),
        )
        .child(
            theme::control(text("×"), dark)
                .key(clear)
                .label(cross)
                .help(cross)
                .font(type_::BODY)
                .color(t.text_secondary)
                .role("button")
                .focusable(true)
                .disabled(sent)
                .on_press(drop),
        )
}

/// What was seen is drawn from the window's prefs, not `local`: it outlives the window, so it is
/// `State::prefs`, which every press here writes back to disk; `local` holds only the deck's
/// refusals. The header, its count and whether the panel is open are the layout's (S20).
pub fn draw(
    v: &serde_json::Value,
    prefs: &Prefs,
    local: &Local,
    pending: &Pending,
    cx: &mut Cx<State>,
) -> El {
    // A region the view cannot be read as draws empty rather than taking the window down.
    let view = Notifications::deserialize(v).unwrap_or_default();
    let dark = cx.system_dark();
    let (t, ink) = (tok::theme(dark), theme::tokens(dark).state.unacknowledged);
    let unseen: Vec<&Open> = view
        .open
        .iter()
        .filter(|one| shown(prefs, &one.id, one.writes))
        .collect();
    let mut panel = col().key("notifications").gap(space::within);
    // Nothing to show draws blank, as the HTML deck (rune-panes A2).
    if view.notices.is_empty() && unseen.is_empty() {
        return panel;
    }

    let listed: Vec<(String, u32)> = unseen
        .iter()
        .map(|one| (one.id.clone(), one.writes))
        .collect();
    let noticed: Vec<String> = view.notices.iter().map(|one| one.id.clone()).collect();
    panel = panel.child(
        theme::control(underlined("Mark all seen", t.text_secondary), dark)
            .key("notifications-mark-all")
            .font(type_::BODY)
            .ml(space::s3)
            .self_start()
            .role("button")
            .disabled(pending.is_sent(CLEAR_ALL))
            .on_press(move |s: &mut State| {
                listed
                    .iter()
                    .for_each(|(id, writes)| seen_drawn(s, id, *writes));
                keep(&s.prefs);
                let ids = noticed.clone();
                clear(s, CLEAR_ALL, DeckAction::ClearNotices { ids });
            }),
    );
    // Mark all seen's own refusal; its prefs half is the window's and has already happened.
    let all = "notifications-mark-all-refused".into();
    panel = refusal(panel, local, CLEAR_ALL, all, ink, dark);
    // deck.css `.mark-all-form` and `.notice`: a hairline under Mark all seen and under every notice.
    let rule = |level| theme::rule(level, dark);
    panel = panel.child(rule(theme::Rule::Group).key("notifications-mark-all-rule"));
    // Each row's list, its place there, which only names its element, and its thread's id.
    let notices = view.notices.iter().enumerate();
    let rows: Rc<[(&str, usize, String)]> = notices
        .map(|(i, one)| ("notices", i, one.id.clone()))
        .chain((unseen.iter().enumerate()).map(|(i, one)| ("open", i, one.id.clone())))
        .collect();
    let keys = rows.clone();
    // Only the rows near the viewport are built, however many there are.
    let list = col()
        .key("notifications-list")
        .w_full()
        .gap(space::within)
        .growth(GrowthSpec::default())
        .virtual_rows(
            rows.len(),
            size::row,
            move |_: &State, i| format!("{}-{}", keys[i].0, keys[i].2).into(),
            move |s: &State, i| {
                let (list, at, id) = &rows[i];
                item(s, list, *at, id, dark).unwrap_or_else(col)
            },
        );
    panel.child(list)
}

/// Thread `id` of the pane's `list` in the window's view, none once it has gone from it.
fn find<'a>(s: &'a State, list: &str, id: &str) -> Option<&'a Value> {
    let all = s.view.regions.get("notifications")?.get(list)?.as_array()?;
    all.iter().find(|one| one["id"] == id)
}

/// Marks thread `id` seen at `writes`, the pilot's write count it was drawn with, if the pane still lists it: what
/// the pilot wrote since was never shown.
fn seen_drawn(s: &mut State, id: &str, writes: u32) {
    if find(s, "open", id).is_some() {
        mark_seen(&mut s.prefs, id, writes);
    }
}

/// The row of thread `id`: a notice with its refusal and hairline under it, or an open thread.
fn item(s: &State, list: &str, at: usize, id: &str, dark: bool) -> Option<El> {
    let v = find(s, list, id)?;
    let to = id.to_string();
    let block = col().w_full().gap(space::within);
    if list == "open" {
        let one = Open::deserialize(v).ok()?;
        let k = theme::tokens(dark);
        let words = notice_text(
            "",
            &one.title,
            one.set_off.as_deref(),
            &one.tab,
            tok::theme(dark).text,
            k.quiet,
        );
        let drop = move |s: &mut State| {
            seen_drawn(s, &to, one.writes);
            keep(&s.prefs);
        };
        let key = format!("open-{at}");
        let rule = theme::rule(theme::Rule::Item, dark).key(format!("{key}-rule"));
        let line = line(key, words, id, dark, false, OFF, drop);
        return Some(block.child(line).child(rule));
    }
    let notice = Notice::deserialize(v).ok()?;
    let k = theme::tokens(dark);
    let sent = format!("{CLEAR}{id}");
    let key = sent.clone();
    let words = notice_text(
        &notice.kind,
        &notice.title,
        notice.set_off.as_deref(),
        &notice.resolution,
        tok::theme(dark).text,
        k.quiet,
    );
    let drop = move |s: &mut State| {
        if find(s, "notices", &to).is_some() {
            clear(s, &key, DeckAction::ClearNotice { id: to.clone() });
        }
    };
    let out = s.pending.is_sent(&sent);
    let key = format!("notice-{at}");
    let block = block.child(line(key, words, id, dark, out, "Clear this notice", drop));
    let refused = format!("notice-{at}-refused");
    let local = &s.regions.notifications;
    let block = refusal(block, local, &sent, refused, k.state.unacknowledged, dark);
    Some(block.child(theme::rule(theme::Rule::Item, dark).key(format!("notice-{at}-rule"))))
}
