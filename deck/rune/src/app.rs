//! The window's state and its one view: every region drawn from one `View` (spec 6a).

use std::cell::Cell;
use std::collections::HashMap;
use std::rc::Rc;

use rune::tok;
use rune::{AppSpec, Cx, El, Key, ScrollSpec, Titlebar, Tx, Waker, col, row, text};

use crate::act;
use crate::client::{Client, Query, View};
use crate::layout;
use crate::live::{self, Feed};
use crate::prefs::{self, Prefs};
use crate::regions::{self, Locals};
use crate::theme::{self, size, space, type_};

#[derive(Debug, Default)]
pub struct State {
    pub view: View,
    pub query: Query,
    pub regions: Locals,
    /// The window's own view state, loaded once and written back by the region that changes it (A4).
    pub prefs: Prefs,
    /// No view could be read: the daemon is down, or the client refused its address.
    pub down: bool,
    /// What the live reader leaves for `poll`; none until `setup` starts it.
    pub live: Option<live::Inbox>,
    /// A panel resize in hand.
    pub layout: layout::Local,
    /// The posts in flight, settled once in `poll`.
    pub pending: act::Pending,
    /// The screens the window has left, and the ones it went back from (spec 25).
    pub history: History,
    /// The centre viewport's offset as last drawn, which Up and Down step from (A5).
    pub centre_y: Rc<Cell<f32>>,
    /// Each thread's offset as it was left, by its `centre_key`, and the one to go back to once it is drawn (E5).
    pub places: HashMap<String, f32>,
    pub resume: Option<f32>,
}

impl State {
    /// Down with no view read yet: the regions know nothing, so they draw nothing rather than
    /// an empty state that claims there is nothing (S32).
    pub fn blind(&self) -> bool {
        self.down && self.view.regions.is_empty()
    }
}

/// Back and forward through the queries the window has asked for.
#[derive(Debug, Default)]
pub struct History {
    back: Vec<Query>,
    forward: Vec<Query>,
}

/// The one way the window moves to another screen: the live reader is told, the step is
/// remembered, and anything ahead of it is forgotten.
pub fn go(s: &mut State, query: Query) {
    if query == s.query {
        return;
    }
    let from = s.query.clone();
    s.history.back.push(from);
    s.history.forward.clear();
    visit(s, query);
}

/// The previous screen, the one now open kept for `forward`; none when there is no previous one.
pub fn back(s: &mut State) {
    if let Some(query) = s.history.back.pop() {
        let from = s.query.clone();
        s.history.forward.push(from);
        visit(s, query);
    }
}

/// A thread's way off (escape.mjs `leave`): `back` when the screen behind is a deck page, since
/// another thread is no way off; otherwise to `deck`, the deck that owns the thread.
pub fn leave(s: &mut State, deck: Query) {
    if s.history.back.last().is_some_and(|q| q.id.is_none()) {
        back(s);
    } else {
        go(s, deck);
    }
}

/// The screen `back` left, the one now open kept for `back`.
pub fn forward(s: &mut State) {
    if let Some(query) = s.history.forward.pop() {
        let from = s.query.clone();
        s.history.back.push(from);
        visit(s, query);
    }
}

fn visit(s: &mut State, query: Query) {
    // A file in front belongs to the screen left.
    regions::viewer::close(s);
    if let Some(live) = &s.live {
        live.ask(&query);
    }
    // A reply the deck took, left before the view that lists it, is there on a quick return.
    let reply = &s.regions.reply;
    if let (Some(live), Some(id), Some(echo), None) =
        (&s.live, &s.query.id, reply.echo(), &reply.sent)
    {
        live.held().said(id, echo);
    }
    // Each thread has its own reply box: words typed here never post on another, the box left is
    // kept for its thread's return (spec 14), and the last thread's box is not drawn while the next
    // one's view is on its way.
    if query.id != s.query.id {
        let r = &mut s.regions;
        regions::reply::switch(
            &mut r.drafts,
            &mut r.reply,
            s.query.id.as_deref(),
            query.id.as_deref(),
        );
        s.view.regions.remove("reply");
    }
    // A held screen draws on the press; the answer just asked for then replaces it (rune-memory spec 1).
    if let Some(live) = &s.live {
        live.held().show(&query, &mut s.view);
    }
    if s.query.screen == "thread" {
        s.places.insert(centre_key(&s.query), s.centre_y.get());
    }
    s.resume = s.places.get(&centre_key(&query)).copied();
    s.centre_y.set(s.resume.unwrap_or(0.0));
    s.query = query;
    see_open(s);
}

/// The open thread is one the user has seen (rune-web-parity F68).
fn see_open(s: &mut State) {
    if let ("thread", Some(id)) = (s.query.screen.as_str(), s.query.id.clone()) {
        regions::notifications::seen(s, &id);
    }
}

/// The window's keys: Alt+Left and Alt+Right walk the history, Escape and Left are the thread's,
/// and the page keys, Home, End, Up and Down scroll the centre (A5). A focused text field
/// keeps its keys, all but the zoom's and the thread's Ctrl+, and Ctrl+.; a focused control keeps only the scroll
/// keys, and an open reply question the thread's Escape and Left.
pub fn key(s: &mut State, ev: &rune::KeyEvent, tx: &mut Tx) -> bool {
    if let Some(dir) = zoom_key(ev) {
        zoom(s, dir);
        return true;
    }
    // Behind a file in front the thread's keys wait: they are the viewer's, with nothing in it focused too.
    if s.regions.media.front.is_some() {
        return regions::viewer::key(s, ev, tx);
    }
    // A text field takes Alt+arrows itself and does not pass them on; a clicked button does, so
    // the history keys still work after any click.
    if ev.mods.alt {
        match ev.key {
            Key::Left => back(s),
            Key::Right => forward(s),
            _ => return false,
        }
        return true;
    }
    regions::thread::key(s, ev, tx) || scroll(s, ev, tx)
}

/// The centre viewport's key prefix (L4); `centre_key` adds the screen and the thread.
pub const CENTRE: &str = "centre-scroll";

/// One viewport per screen and thread: a thread opened anew starts at its top, and a live
/// refetch of the same one keeps its offset (L4).
fn centre_key(q: &Query) -> String {
    format!("{CENTRE}-{}-{}", q.screen, q.id.as_deref().unwrap_or(""))
}

/// Up and Down's step, a browser's arrow step.
const STEP: f32 = 40.0;

/// The centre's text fields: the reply box, and the header's new-deck path.
const FIELDS: [&str; 2] = ["reply-text", "add-deck-path"];

/// The centre's scroll keys, heard only with nothing focused: a focused control's own scroll
/// view takes the page keys, Home and End from Rune. A centre field's editor keeps the rest, and
/// the page keys it passes on are dropped here, or Rune would page the centre (spec 8a).
fn scroll(s: &State, ev: &rune::KeyEvent, tx: &mut Tx) -> bool {
    if let Some(focused) = tx.focused() {
        return FIELDS.contains(&focused) && matches!(ev.key, Key::PageUp | Key::PageDown);
    }
    let key = centre_key(&s.query);
    match ev.key {
        Key::PageUp => tx.scroll_page(key, -1),
        Key::PageDown => tx.scroll_page(key, 1),
        Key::Home => tx.scroll_to_y(key, 0.0),
        Key::End => tx.scroll_to_bottom(key),
        Key::Up => tx.scroll_to_y(key, s.centre_y.get() - STEP),
        Key::Down => tx.scroll_to_y(key, s.centre_y.get() + STEP),
        _ => return false,
    }
    true
}

/// `root` with the mouse's side buttons wired to `back` and `forward`, wherever on it they press,
/// and Ctrl+wheel to the zoom: one notch, one level (spec 1).
pub fn mouse_nav(root: El) -> El {
    root.pointer_buttons([rune::PointerButton::Back, rune::PointerButton::Forward])
        .on_background_press_tx(|s: &mut State, tx: &mut Tx| match tx.button() {
            rune::PointerButton::Back => back(s),
            rune::PointerButton::Forward => forward(s),
            _ => {}
        })
        .on_magnify(|s: &mut State, ev: rune::MagnifyEvent, _: &mut Tx| {
            if ev.delta != 0.0 {
                zoom(s, if ev.delta > 0.0 { 1 } else { -1 });
            }
            true
        })
}

/// Chrome's zoom levels, which Ctrl+wheel and Ctrl+=/- walk (spec 1).
pub const ZOOMS: [f32; 11] = [0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0];

/// The level after `level`: the next one up for `dir > 0`, down for `dir < 0`, held at the table's
/// ends; `dir` 0 is 100 %. A level off the table steps to the table's next one past it.
pub fn zoom_step(level: f32, dir: i32) -> f32 {
    const NEAR: f32 = 0.001;
    match dir.signum() {
        1 => ZOOMS
            .into_iter()
            .find(|&k| k > level + NEAR)
            .unwrap_or(ZOOMS[ZOOMS.len() - 1]),
        -1 => ZOOMS
            .into_iter()
            .rev()
            .find(|&k| k < level - NEAR)
            .unwrap_or(ZOOMS[0]),
        _ => 1.0,
    }
}

/// The deck's mark, `deck/ui/favicon.svg`'s two cards at 256 px, for the taskbar and Alt+Tab (A1).
pub const ICON: &[u8] = include_bytes!("../assets/icon.png");

/// Ctrl+= (or Ctrl++), Ctrl+- and Ctrl+0, as a browser's zoom keys; a text field binds none of
/// them, so they reach the window from one too.
fn zoom_key(ev: &rune::KeyEvent) -> Option<i32> {
    if ev.mods.alt {
        return None;
    }
    match ev.key {
        Key::Command('=' | '+') => Some(1),
        Key::Command('-') => Some(-1),
        Key::Command('0') => Some(0),
        _ => None,
    }
}

/// Steps the window's zoom and keeps it for the next start (A2).
fn zoom(s: &mut State, dir: i32) {
    let next = zoom_step(s.prefs.zoom, dir);
    if next != s.prefs.zoom {
        s.prefs.zoom = next;
        regions::notifications::keep(&s.prefs);
    }
}

/// What the window opens on (ui-design-workflow S2, spec 7): `--open <route>`, the HTML deck's
/// query (`screen=thread&id=itm_x`). Every other argument is Rune's, its own `--theme light|dark`
/// for the mode among them.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Start {
    pub query: Query,
}

const OPEN: &str = "--open";
/// The screens `/api/view` serves; deck/view/index.mjs `SCREENS` and deck/rune/surface.json
/// `screens` name the same four.
const SCREENS: [&str; 4] = ["home", "thread", "items", "archive"];

impl Start {
    /// `pilot-deck`'s own flag out of `args` (without the program name): `--open`, at most once,
    /// with a value. Rune's flags are left for Rune.
    pub fn from_args(args: impl IntoIterator<Item = String>) -> Result<Start, String> {
        let mut start = Start::default();
        let mut open = false;
        let mut args = args.into_iter();
        while let Some(flag) = args.next() {
            if flag != OPEN {
                continue;
            }
            if std::mem::replace(&mut open, true) {
                return Err(format!("{flag} is given twice"));
            }
            let value = args.next().ok_or_else(|| format!("{flag} needs a value"))?;
            start.query = route(&value)?;
        }
        Ok(start)
    }

    /// The arguments Rune reads: `args` without `--open` and its value.
    pub fn rune_args(&self, args: impl IntoIterator<Item = String>) -> Vec<String> {
        let mut args = args.into_iter();
        let mut rune = Vec::new();
        while let Some(arg) = args.next() {
            if arg == OPEN {
                args.next();
            } else {
                rune.push(arg);
            }
        }
        rune
    }
}

/// A route, `key=value` pairs joined by `&`, into a query: each key one of `Query`'s, at most once,
/// with a value; `screen` one `/api/view` serves, and `all` only `1`.
fn route(text: &str) -> Result<Query, String> {
    let mut query = Query::default();
    let mut seen = Vec::new();
    for pair in text.split('&') {
        let (key, value) = pair
            .split_once('=')
            .filter(|(_, v)| !v.is_empty())
            .ok_or_else(|| format!("{OPEN} {text}: {pair} is not key=value"))?;
        if seen.contains(&key) {
            return Err(format!("{OPEN} {text}: {key} is given twice"));
        }
        seen.push(key);
        match key {
            "screen" if SCREENS.contains(&value) => query.screen = value.into(),
            "screen" => {
                return Err(format!(
                    "{OPEN} {text}: no screen {value}; use {}",
                    SCREENS.join(", ")
                ));
            }
            "all" if value == "1" => query.all = true,
            "run" => query.run = Some(value.into()),
            "ticket" => query.ticket = Some(value.into()),
            "id" => query.id = Some(value.into()),
            // The archive's open sections and widened ones, as the client sends them (archive-speed S1).
            "open" => {
                query.archive.open = value
                    .split(',')
                    .filter(|key| !key.is_empty())
                    .map(str::to_string)
                    .collect()
            }
            "more" => {
                for pair in value.split(',') {
                    let (section, n) = pair
                        .rsplit_once(':')
                        .and_then(|(k, n)| Some((k, n.parse::<u32>().ok()?)))
                        .ok_or_else(|| format!("{OPEN} {text}: more {pair} is not key:n"))?;
                    query.archive.more.insert(section.into(), n);
                }
            }
            _ => {
                return Err(format!(
                    "{OPEN} {text}: {key}={value} is not screen, run, all=1, ticket, id, open or more"
                ));
            }
        }
    }
    Ok(query)
}

impl State {
    /// The first view, read once, of the screen `start` opens on; an error leaves the window up
    /// and saying so (spec 10).
    pub fn load(start: Start) -> State {
        let query = start.query;
        let prefs = prefs::dir()
            .map(|dir| Prefs::load(&dir))
            .unwrap_or_default();
        match Client::from_env().and_then(|client| client.view(&query)) {
            Ok(view) => State {
                view,
                query,
                prefs,
                ..State::default()
            },
            Err(err) => {
                eprintln!("pilot-deck: {err}");
                State {
                    query,
                    prefs,
                    down: true,
                    ..State::default()
                }
            }
        }
    }
}

/// The window as `main` runs it: the first view, then the live reader feeding `poll`.
pub fn spec() -> AppSpec<State> {
    AppSpec {
        setup: Some(setup),
        poll: Some(poll),
        on_key: Some(key),
        // The face for a computer that has none of the web page's (`type_::UI`).
        fonts: &[
            include_bytes!("../assets/fonts/JetBrainsMono-Regular.ttf"),
            include_bytes!("../assets/fonts/JetBrainsMono-Medium.ttf"),
            include_bytes!("../assets/fonts/JetBrainsMono-Bold.ttf"),
        ],
        families: (type_::UI, type_::MONO),
        ..AppSpec::new(
            "pilot deck",
            (1280.0, 800.0),
            || State::load(Start::default()),
            view,
        )
    }
}

/// The window's app: `spec`, with Tab and Shift+Tab visiting every focusable control, as Rune
/// visits only text fields and lists by default, and the window's own title bar in place of the
/// native one (DESIGN.md §4b): Rune keeps the resize edges, snap layouts and caption buttons, and
/// `layout::strips` draws the band that drags the window.
pub fn app() -> rune::App<State> {
    rune::App::new(spec())
        .tab_visits_controls(true)
        .titlebar(Titlebar::new(size::titlebar))
        // Centred on its monitor when it opens: the OS's cascade put its close button off a
        // 1440-wide screen.
        .on_window(|window| window.center())
        .on_visibility(|s, seen, _| crate::regions::media::seen(s, seen))
        // A fast exit runs no destructors: the window's clip copies go here (deck-media N5).
        .on_close(|s, _| crate::regions::media::forget_clips(s))
        .on_quit(|s, _| crate::regions::media::forget_clips(s))
}

/// Starts the live reader on the window's query; a client refused here leaves `load`'s word.
pub fn setup(s: &mut State, wake: Waker) {
    s.pending.wake = Some(wake.clone());
    match Client::from_env() {
        Ok(client) => s.live = Some(live::start(client, s.query.clone(), wake)),
        Err(err) => eprintln!("pilot-deck: no live view: {err}"),
    }
}

/// Takes what the reader last left: a view replaces the whole `view` and nothing else, so a
/// draft, a scroll and the open panels stay (spec 4); `Down` keeps the last view under the banner.
pub fn poll(s: &mut State, clock: f64, tx: &mut Tx) -> bool {
    // Every post through `act::send` is answered here, once, on the control that sent it.
    let answered = s.pending.settle();
    for (key, acted) in &answered {
        let reason = act::refusal(acted);
        let r = &mut s.regions;
        regions::queue::answered(&mut r.queue, key, reason.clone());
        regions::history::answered(&mut r.history, key, reason.clone());
        regions::chat::answered(&mut r.chat, key, reason.clone());
        // A box left with its press out takes that press's answer, not the box now open.
        let reply = match r.drafts.out() {
            Some(left) => left,
            None => &mut r.reply,
        };
        regions::reply::answered(reply, key, reason.clone());
        // Done's, Run's or Stop's answer is for the thread it was pressed on, and shows only while that one is open.
        let pressed = regions::thread::pressed_on(key);
        if pressed.is_some() && pressed == s.query.id.as_deref() {
            r.reply.refused = reason.clone();
        }
        regions::tickets::answered(&mut r.tickets, key, reason.clone());
        regions::notifications::answered(&mut r.notifications, key, reason);
        regions::tabs::answered(s, key, acted);
        regions::strip::answered(s, key, acted);
    }
    regions::tickets::carry(s);
    let settled = !answered.is_empty();
    let read = regions::usage::poll(s, clock, tx);
    regions::archive::poll(s);
    let fed = match s.live.as_ref().and_then(live::Inbox::take) {
        Some(Feed::View(view)) => {
            // Data the server brought lands instantly unless asked: a card arriving live springs in (spec 5).
            tx.animated();
            // Region by region, so a side pane whose data did not change stays kept (rune-memory L7).
            (s.view.screen, s.view.seq) = (view.screen, view.seq);
            s.view.regions.land(view.regions);
            s.regions.archive.new_view();
            see_open(s);
            s.down = false;
            true
        }
        Some(Feed::Down) => !std::mem::replace(&mut s.down, true),
        None => false,
    };
    // Pictures fetched and decoded, and uploads answered, since the last poll (deck-media S6).
    let media = regions::media::poll(s);
    regions::viewer::settle(s, tx);
    fed | settled | read | media
}

/// The window: the side strips around the centre column (`layout`).
pub fn view(s: &State, cx: &mut Cx<State>) -> El {
    // Text and fields given no colour draw in the page's ink, not Rune's white.
    cx.foreground(theme::tokens(cx.system_dark()).text);
    // Keyboard focus as a web page has it: every pressable control is a Tab stop, and Enter or
    // Space on the focused one presses it, as an HTML `<button>` does.
    cx.web_focus();
    // Browser page zoom, on every run: a run that does not set it is unzoomed (L1).
    cx.zoom(s.prefs.zoom);
    layout::strips(s, cx)
}

/// A centre region of the view in hand, or Null. Between two screens the window holds the old
/// view's regions until the new one lands; a region of another screen is never drawn (S6).
pub fn centre_region<'a>(s: &'a State, name: &str) -> &'a serde_json::Value {
    static NULL: serde_json::Value = serde_json::Value::Null;
    // A view that names no screen has not landed from the deck (the deck's always do): not gated.
    if !s.view.screen.is_empty() && s.view.screen != s.query.screen {
        return &NULL;
    }
    s.view.regions.get(name).unwrap_or(&NULL)
}

/// deck.css's `.checkout-banner`: the folder a deck serves from, when that is a checkout.
fn checkout_banner(root: &str, dark: bool) -> El {
    let amber = theme::tokens(dark).state.waiting;
    let said = text(format!("This deck serves from a checkout: {root}")).font(type_::BODY);
    col()
        .key("checkout-banner")
        .role("status")
        .px(space::s4)
        .py(space::s2)
        .radius(space::s2)
        .border(1.0, amber)
        .child(theme::content(said.color(amber).wrap_anywhere(), dark))
}

/// The centre column, top to bottom as the page has it: the header (usage over the deck tabs, or a thread's head
/// over usage) and a rule, the one part that scrolls, and a thread's reply box under it, always in view. A thread
/// opens at its top, or where it was left.
pub fn center(s: &State, cx: &mut Cx<State>) -> El {
    let dark = cx.system_dark();
    let t = tok::theme(dark);
    let region = |name: &str| centre_region(s, name);
    let r = &s.regions;
    let mut screen = col();
    if s.down {
        screen = screen.child(
            row()
                .gap(space::between)
                .pb(space::s4)
                .child(
                    text("deck not running")
                        .font(type_::BODY)
                        .color(t.text_secondary),
                )
                .child(
                    theme::control(text("Retry"), dark)
                        .key("retry")
                        .font(type_::BODY)
                        .color(t.text)
                        .role("button")
                        .on_press(|s: &mut State| {
                            if let Some(live) = &s.live {
                                live.retry();
                            }
                        }),
                ),
        );
    }
    if s.blind() {
        return screen;
    }
    // Every screen's view names the checkout, so it stands through a move between two screens.
    let strip = s.view.regions.get("strip");
    if let Some(root) = strip.and_then(|strip| strip["checkout"].as_str()) {
        screen = screen.child(col().pb(space::s4).child(checkout_banner(root, dark)));
    }
    let on_thread = s.query.screen == "thread";
    let thread = region("thread");
    let none = serde_json::Value::Null;
    let usage = s.view.regions.get("usage").unwrap_or(&none);
    let usage = regions::usage::draw(usage, &r.usage, cx);
    let header = col().key("header").gap(space::s5).pb(space::s4);
    let header = if on_thread {
        header.child(regions::thread::head(thread, cx)).child(usage)
    } else {
        header
            .child(usage)
            .child(regions::tabs::draw(region("tabs"), &r.tabs, &s.pending, cx))
    };
    screen = screen.child(header).child(theme::separator(dark));
    // The archive lists its own rows, or with a row's `id` draws that row's detail instead (A3).
    let archive_list = s.query.screen == "archive" && s.query.id.is_none();
    // The archive's bar stays put under the tabs while its list scrolls (archive-page S19): still one
    // viewport (L4), the bar above it.
    if archive_list
        && let Some(band) =
            regions::archive::band(region("archive"), &r.archive, s.prefs.archive_sort, cx)
    {
        // As far under the rule as the viewport's first region.
        screen = screen.child(col().pt(space::between + theme::RING_ROOM).child(band));
    }
    // The queue is the home page's and the thread page lists no settled threads
    // (view/queue.mjs, history.mjs): a region a screen withholds is not drawn, rather than saying
    // there is nothing in it.
    // The scroll viewport clips its content, so the content is inset on all four sides by the pill
    // rule's room (L4): a control at any edge draws its focus ring whole. The inset is the content's own
    // padding, since a viewport's bottom padding is not scrolled to. It fills the viewport at least, so a
    // region that scrolls itself (the archive's detail) still has the viewport's height to grow into.
    // Home's first card meets the rule under the tabs, as the page's does, its own top padding the room;
    // the items screen's runs stand 1.25rem under it.
    let top = match s.query.screen.as_str() {
        "home" => space::s0,
        "items" => space::s5 + space::s2,
        _ => space::between + theme::RING_ROOM,
    };
    let mut body = col()
        .key("centre-content")
        .w_full()
        .grow(1.0)
        .padding(theme::RING_ROOM)
        .pt(top)
        .pb(space::between)
        .gap(space::between);
    if s.query.screen == "home" {
        body = body.child(regions::queue::draw(
            region("queue"),
            &r.queue,
            &r.drafts,
            cx,
        ));
    }
    if on_thread {
        let pictures = regions::reply::pictures(region("reply"), &r.reply, dark);
        body = body.child(regions::thread::draw(
            thread, &r.reply, pictures, &r.media, cx,
        ));
        // The reply box says why a press was refused; a closed thread has no box (rune-memory E3).
        let boxed = region("reply")["mode"] == "reply";
        if let (false, Some(reason)) = (boxed, &r.reply.refused) {
            let red = theme::tokens(dark).accent.red;
            let words = text(reason).key("refused").font(type_::BODY).color(red);
            body = body.child(words.wrap());
        }
    }
    // The archive withholds history's rows (archive-page L11).
    if archive_list {
        body = body.child(regions::archive::draw(region("archive"), &r.archive, cx));
    } else if s.query.screen == "archive" {
        let detail = regions::archive_detail::Detail::of(region("archiveDetail"));
        body = body.child(regions::archive_detail::draw(&detail, cx));
    } else if !on_thread {
        body = body.child(regions::history::draw(
            region("history"),
            &r.history,
            &r.queue,
            &r.drafts,
            cx,
        ));
    }
    let at = s.centre_y.clone();
    let key = centre_key(&s.query);
    let mut viewport = col()
        .key(key.clone())
        // Out by the content's inset, so the content lines up with the header.
        .mx(-theme::RING_ROOM)
        .grow(1.0)
        .min_h(space::s0)
        .scroll(ScrollSpec {
            stick_bottom: false,
        })
        .on_scroll_offset(move |pos| at.set(pos.offset[1]))
        .child(body);
    // Once this thread has landed: an empty viewport has no such place, nor may the thread just left, drawn
    // until then with its `reply` gone (`visit`).
    if s.resume.is_some() && !thread.is_null() && !region("reply").is_null() {
        viewport = viewport.on_layout_tx(move |s: &mut State, _, tx: &mut Tx| {
            if let Some(y) = s.resume.take() {
                tx.scroll_to_y(key.clone(), y);
            }
        });
    }
    screen = screen.child(viewport);
    if on_thread {
        // At most half the window (E3): past that its fields scroll, its buttons staying in view.
        let window = cx.layout_with("content", |r| r[3]);
        let mut reply = regions::reply::draw(region("reply"), &r.reply, cx)
            .min_h(space::s0)
            .pb(space::s3);
        if let Some(window) = window {
            reply = reply.max_h(window / 2.0);
        }
        screen = screen.child(reply);
    }
    screen
}
