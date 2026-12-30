//! rune-deck-ui S39: back and forward through the screens the window has been on, by the mouse's
//! side buttons and Alt+Left / Alt+Right (spec 25).

use crate::support;

use pilot_deck::app::{self, State};
use pilot_deck::client::{Query, View};
use pilot_deck::prefs::Prefs;
use pilot_deck::regions;
use rune::{
    Cx, El, Env, Key, KeyEvent, MagnifyEvent, Mods, PointerButton, Runtime, col, el, text_input,
};
use serde_json::json;

fn at(id: &str) -> Query {
    Query {
        id: Some(id.into()),
        ..Query::default()
    }
}

#[test]
fn history_goes_back_and_forward_and_a_new_visit_clears_forward() {
    let mut s = State::default();
    let (a, b, c) = (Query::default(), at("b"), at("c"));
    app::go(&mut s, b.clone());
    app::go(&mut s, c.clone());
    assert_eq!(s.query, c);

    app::back(&mut s);
    assert_eq!(s.query, b);
    app::back(&mut s);
    assert_eq!(s.query, a);
    app::back(&mut s);
    assert_eq!(s.query, a, "back at the first screen stays");

    app::forward(&mut s);
    assert_eq!(s.query, b);

    // A new visit from B drops C from the forward side.
    let d = at("d");
    app::go(&mut s, d.clone());
    app::forward(&mut s);
    assert_eq!(s.query, d, "forward with nothing ahead stays");
    app::back(&mut s);
    assert_eq!(s.query, b);
    app::back(&mut s);
    assert_eq!(s.query, a);
}

#[test]
fn going_to_the_screen_already_open_adds_no_step() {
    let mut s = State::default();
    app::go(&mut s, Query::default());
    app::go(&mut s, at("b"));
    app::back(&mut s);
    assert_eq!(s.query, Query::default());
    app::back(&mut s);
    assert_eq!(s.query, Query::default());
}

fn plain(_: &State, _: &mut Cx<State>) -> El {
    app::mouse_nav(el().w_full().h_full())
}

fn with_field(s: &State, cx: &mut Cx<State>) -> El {
    col().child(plain(s, cx)).child(
        text_input(&s.regions.reply.draft, rune::tok::type_::BODY)
            .key("field")
            .label("Reply")
            .on_edit(|s: &mut State| &mut s.regions.reply.draft),
    )
}

fn window(draw: fn(&State, &mut Cx<State>) -> El) -> Runtime<State> {
    let mut s = State::default();
    app::go(&mut s, at("b"));
    let mut rt = Runtime::new(s, draw, (400.0, 300.0), Env::new(true, 1.0));
    rt.on_key = app::spec().on_key;
    rt.frame(0.0);
    rt
}

fn alt(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods {
            alt: true,
            ..Mods::default()
        },
    });
    rt.frame(0.0);
}

#[test]
fn alt_left_and_alt_right_move_back_and_forward() {
    let mut rt = window(plain);
    alt(&mut rt, Key::Left);
    assert_eq!(rt.state.query, Query::default());
    alt(&mut rt, Key::Right);
    assert_eq!(rt.state.query, at("b"));
}

#[test]
fn alt_arrows_do_nothing_while_a_field_holds_the_key() {
    let mut rt = window(with_field);
    rt.key(KeyEvent {
        key: Key::Tab,
        mods: Mods::default(),
    });
    rt.frame(0.0);
    assert!(rt.has_focus(), "the field holds focus");
    alt(&mut rt, Key::Left);
    assert_eq!(rt.state.query, at("b"), "Alt+Left in a field goes nowhere");
}

#[test]
fn the_mouse_side_buttons_move_back_and_forward() {
    let mut rt = window(plain);
    let click = |rt: &mut Runtime<State>, b: PointerButton| {
        rt.button_down(100.0, 100.0, b);
        rt.button_up(100.0, 100.0, b);
        rt.frame(0.0);
    };
    click(&mut rt, PointerButton::Back);
    assert_eq!(rt.state.query, Query::default());
    click(&mut rt, PointerButton::Forward);
    assert_eq!(rt.state.query, at("b"));
}

#[test]
fn the_other_ways_to_change_screen_are_steps_too() {
    let mut s = State::default();
    regions::tabs::select(&mut s, Some("run".into()));
    regions::status::choose(&mut s, "tkt");
    let (deck, chosen) = (s.query.run.clone(), s.query.ticket.clone());
    assert_eq!(
        (deck.as_deref(), chosen.as_deref()),
        (Some("run"), Some("tkt"))
    );
    app::back(&mut s);
    assert_eq!(s.query.ticket, None, "back leaves the chosen ticket");
    assert_eq!(s.query.run.as_deref(), Some("run"));
    app::back(&mut s);
    assert_eq!(s.query, Query::default(), "back leaves the chosen deck");
}

fn over_children(_: &State, _: &mut Cx<State>) -> El {
    app::mouse_nav(
        col()
            .w_full()
            .h_full()
            .child(el().size(100.0, 100.0))
            .child(el().size(100.0, 100.0).on_press(|_: &mut State| {})),
    )
}

#[test]
fn a_side_button_pressed_over_a_child_still_goes_back() {
    for y in [50.0, 150.0] {
        let mut rt = window(over_children);
        rt.button_down(50.0, y, PointerButton::Back);
        rt.button_up(50.0, y, PointerButton::Back);
        rt.frame(0.0);
        assert_eq!(rt.state.query, Query::default(), "over the child at y {y}");
    }
}

// deck-ui-keyboard-speed S3: Enter presses the focused control, and its ring draws whole.

const THREAD: &str = "itm_0000000000e1";

/// A home view holding every control the pins press: two deck tabs, a steps card's Done, the reply
/// box, the strip's Create and a notice's Mark all seen.
fn every_control() -> State {
    let regions = [
        (
            "tabs",
            json!({ "tabs": [
                { "code": "D1", "name": "D1", "count": 1, "selected": true },
                { "code": "D2", "name": "D2", "repo": "C:/work/two", "count": 0 },
            ] }),
        ),
        (
            "queue",
            json!({ "cards": [{ "id": THREAD, "title": "Steps", "doneLabel": "Done" }] }),
        ),
        (
            "reply",
            json!({ "mode": "reply", "id": THREAD, "options": [] }),
        ),
        (
            "strip",
            json!({ "all": false, "tab": { "repo": "C:/work/two", "code": "D2" },
                "create": {}, "start": "start", "close": true, "alerts": { "weekly": true } }),
        ),
        (
            "notifications",
            json!({ "notices": [{ "id": "itm_0000000000e2", "title": "Closed" }], "open": [] }),
        ),
    ];
    let mut state = State {
        view: View {
            screen: "home".into(),
            seq: 1,
            regions: regions
                .into_iter()
                .map(|(name, region)| (name.to_string(), region))
                .collect(),
        },
        ..State::default()
    };
    state.prefs.open_panels.insert("notifications".into());
    state
}

/// `every_control` on a thread's page, where the reply box is.
fn on_a_thread() -> State {
    let mut state = every_control();
    state.view.screen = "thread".into();
    state.query.screen = "thread".into();
    let thread = json!({ "title": "Which port?", "body": "Fixture." });
    state.view.regions.insert("thread".into(), thread);
    state
}

fn drawn(state: State) -> Runtime<State> {
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    rt
}

fn key_down(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(0.0);
}

fn focus(rt: &mut Runtime<State>, key: &str) {
    rt.update(|_, tx| tx.focus(key, true));
    rt.frame(0.0);
}

#[test]
fn enter_presses_each_focused_control() {
    // Every post goes to a scratch deck, never the user's on 4321; the prefs Mark all seen keeps go
    // to its directory too.
    let deck = support::Scratch::start();
    let client = support::client_for(&deck);
    let held = support::ENV
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // SAFETY: every test that touches the environment holds `support::ENV`.
    unsafe { std::env::set_var("PILOT_DECK_DIR", &deck.dir) };

    let mut state = every_control();
    state.pending.deck = Some(std::sync::Arc::new(client));
    let mut thread = on_a_thread();
    thread.pending.deck = state.pending.deck.clone();
    thread.regions.reply.draft = rune::TextEdit::new("a reply");
    let mut rt = drawn(state);
    let done_key = format!("card-{THREAD}-done");

    let mut pressed = Vec::new();
    let mut thread = drawn(thread);
    for key in [
        "send",
        &done_key,
        "tab-1",
        "notifications-mark-all",
        // Last: its box holds focus while open.
        "edge-create",
    ] {
        let rt = if key == "send" { &mut thread } else { &mut rt };
        focus(rt, key);
        key_down(rt, Key::Enter);
        let s = &rt.state;
        let ran = match key {
            "send" => s.regions.reply.sent.as_deref() == Some("Reply"),
            "tab-1" => s.query.run.as_deref() == Some("C:/work/two"),
            "edge-create" => s.regions.strip.naming.is_some(),
            "notifications-mark-all" => s.pending.is_sent("clear-notices"),
            _ => s.pending.is_sent(&format!("reply-card-{THREAD}")),
        };
        if ran {
            pressed.push(key.to_string());
        }
    }
    support::reset_deck_env();
    drop(held);
    assert_eq!(pressed.len(), 5, "Return pressed only {pressed:?}");
}

#[test]
fn enter_in_the_reply_box_adds_a_line() {
    let mut state = on_a_thread();
    state.regions.reply.draft = rune::TextEdit::new("one");
    let mut rt = drawn(state);
    focus(&mut rt, "reply-text");
    key_down(&mut rt, Key::Enter);

    assert!(
        rt.state.regions.reply.draft.text.contains('\n'),
        "{:?}",
        rt.state.regions.reply.draft.text
    );
    assert_eq!(rt.state.regions.reply.sent, None, "no post is pending");
}

#[test]
fn focus_after_a_press_stays_usable() {
    let deck = support::Scratch::start();
    let mut state = on_a_thread();
    state.pending.deck = Some(std::sync::Arc::new(support::client_for(&deck)));
    state.regions.reply.draft = rune::TextEdit::new("a reply");
    let mut rt = drawn(state);
    focus(&mut rt, "send");
    key_down(&mut rt, Key::Enter);
    key_down(&mut rt, Key::Tab);

    let focused = rt.elements().into_iter().find(|e| e.focused);
    assert!(focused.is_some(), "Tab after a press lands on a control");
    assert_ne!(
        focused.and_then(|e| e.key).as_deref(),
        Some("tab-0"),
        "not the window's start"
    );
}

// rune-polish S5: a pill keeps `RING_ROOM` clear inside any clip, so every focus ring draws whole
// (spec 4, 11).

/// The ring's reach past a control's rect: 2 px wide at 1 px offset (`theme::control`).
const REACH: f32 = 3.0;

/// A thread screen of `messages` messages, its reply box with options, Close and Dismiss, at `width`.
fn thread_screen(messages: usize, width: f32) -> Runtime<State> {
    let said: Vec<_> = (0..messages)
        .map(|i| json!({ "by": "pilot", "at": "2026-11-21T11:21:00Z", "text": format!("Message {i}.") }))
        .collect();
    let option = |label: &str| json!({ "label": label, "confirm": false, "locked": false, "recommended": false });
    let regions = [
        (
            "tabs",
            json!({ "tabs": [{ "code": "D1", "name": "D1", "count": 1, "selected": true }] }),
        ),
        (
            "thread",
            json!({
                "title": "Which port?",
                "kindLine": { "accent": "plain", "state": "waiting on you", "tone": "unacknowledged",
                    "kind": "question", "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
                "nav": { "code": "D1", "position": "1/4", "run": "C:/work/alpha",
                    "prev": { "id": "itm_0000000000e3" }, "next": { "id": "itm_0000000000e4" } },
                "body": "Fixture.",
                "messages": said,
            }),
        ),
        (
            "reply",
            json!({ "mode": "reply", "id": THREAD, "options": [option("Yes"), option("No")],
                "close": { "confirm": true }, "dismiss": true }),
        ),
    ];
    let state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: regions
                .into_iter()
                .map(|(name, region)| (name.to_string(), region))
                .collect(),
        },
        query: Query {
            screen: "thread".into(),
            id: Some(THREAD.into()),
            run: Some("C:/work/alpha".into()),
            ..Query::default()
        },
        ..State::default()
    };
    let mut rt = Runtime::new(state, app::view, (width, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    rt.frame(2.0);
    rt
}

fn inside(r: [f32; 4], grown: f32, clip: [f32; 4]) -> bool {
    r[0] - grown >= clip[0]
        && r[1] - grown >= clip[1]
        && r[0] + r[2] + grown <= clip[0] + clip[2]
        && r[1] + r[3] + grown <= clip[1] + clip[3]
}

/// Whether the element keyed `key` clips what it holds: the centre viewport, the side area, a
/// pane and its body, the chat log, the reply box's fields (every `clip_soft` and `scroll` on the thread screen).
fn clips(key: &str) -> bool {
    let pane = key
        .strip_prefix("panel-")
        .map(|rest| rest.strip_suffix("-body").unwrap_or(rest));
    key.starts_with(app::CENTRE)
        || key == "side"
        || key == "chat-messages"
        || key == "reply-fields"
        || pane.is_some_and(|name| !name.contains('-'))
}

#[test]
fn every_ring_sits_inside_its_clip() {
    for width in [1280.0, 800.0] {
        let rt = thread_screen(2, width);
        let all = rt.elements();
        let live: Vec<_> = all.iter().filter(|e| !e.exiting).collect();
        // The list fails loudly, not open: each clip on this screen is one it names.
        for key in [
            "side",
            "panel-chat",
            "panel-chat-body",
            "panel-status",
            "panel-status-body",
            "reply-fields",
        ] {
            assert!(
                clips(key) && live.iter().any(|e| e.key.as_deref() == Some(key)),
                "{key} is not a clip the list finds at {width}"
            );
        }
        assert!(
            live.iter()
                .any(|e| e.key.as_deref().is_some_and(|k| k.starts_with(app::CENTRE))),
            "no centre viewport at {width}"
        );
        let window = [0.0, 0.0, width, 800.0];
        // A control's nearest clip: the innermost clipping element it sits in, else the window.
        let clip_of = |e: &rune::ElementInfo| {
            live.iter()
                .filter(|a| a.key.as_deref().is_some_and(clips))
                .filter(|a| e.path.starts_with(&format!("{}/", a.path)))
                .max_by_key(|a| a.path.len())
                .map_or(window, |a| a.visible)
        };
        let drawn: Vec<_> = live
            .iter()
            .filter(|e| e.focusable && !e.inert && e.visible[2] > 0.0 && e.visible[3] > 0.0)
            // A word tab part way under the edge's fold is scrolled whole before it takes the focus.
            .filter(|e| !(e.path.contains("/edge-left/") && e.visible[3] < e.rect[3]))
            .collect();
        for side in ["edge-chat", "panel-chat-head", "panel-status-head"] {
            assert!(
                drawn.iter().any(|e| e.key.as_deref() == Some(side)),
                "{side} is not drawn at {width}"
            );
        }
        let cut: Vec<_> = drawn
            .iter()
            .filter_map(|e| {
                let clip = clip_of(e);
                (!inside(e.rect, REACH, clip))
                    .then(|| format!("{:?} {:?} in {clip:?}", e.key, e.rect))
            })
            .collect();
        assert!(
            cut.is_empty(),
            "at {width}, grown by {REACH} these leave their clip: {cut:#?}"
        );
    }
}

// rune-polish S2: Ctrl+wheel and Ctrl+=/-/0 zoom the whole window through Chrome's levels (spec 1).

#[test]
fn notches_up_walk_chromes_levels() {
    // Chrome's levels: 100 % up is 110, 125, 150, so 125 is two notches up, not the slice's three.
    let up = |n: usize| (0..n).fold(1.0, |level, _| app::zoom_step(level, 1));
    assert_eq!((up(2), up(3)), (1.25, 1.5));
    let walked: Vec<f32> = std::iter::successors(Some(0.5), |&k| {
        Some(app::zoom_step(k, 1)).filter(|&next| next != k)
    })
    .collect();
    assert_eq!(
        walked,
        [0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0],
        "every level once, held at 200 %"
    );
    assert_eq!(app::zoom_step(0.5, -1), 0.5, "50 % down stays");
    assert_eq!(app::zoom_step(1.0, -1), 0.9);
    assert_eq!(app::zoom_step(1.75, 0), 1.0, "dir 0 resets");
}

/// A scratch prefs directory of its own, so a zoom write never reaches the user's `rune-deck.json`.
fn prefs_dir(tag: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("pilot-deck-zoom-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
}

#[test]
fn the_level_survives_a_restart() {
    let dir = prefs_dir("restart");
    let prefs = Prefs {
        zoom: 1.5,
        ..Prefs::default()
    };
    prefs.save(&dir).unwrap();
    assert_eq!(Prefs::load(&dir).zoom, 1.5);

    // A file from before S2, and one with a zoom it cannot use, read as 100 %; the rest still loads.
    for text in [
        r#"{ "side_hidden": true }"#,
        r#"{ "side_hidden": true, "zoom": "big" }"#,
        r#"{ "side_hidden": true, "zoom": 40.0 }"#,
    ] {
        std::fs::write(dir.join("rune-deck.json"), text).unwrap();
        let loaded = Prefs::load(&dir);
        assert_eq!((loaded.zoom, loaded.side_hidden), (1.0, true), "{text}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn ctrl_wheel_and_ctrl_keys_drive_it() {
    let dir = prefs_dir("drive");
    let held = support::ENV
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // SAFETY: every test that touches the environment holds `support::ENV`.
    unsafe { std::env::set_var("PILOT_DECK_DIR", &dir) };

    let mut rt = window(plain);
    let before = rt.state.prefs.zoom;
    rt.magnify_event(MagnifyEvent::new(0.6).at(100.0, 100.0));
    rt.frame(0.0);
    let stepped = rt.state.prefs.zoom;
    let saved = Prefs::load(&dir).zoom;
    rt.magnify_event(MagnifyEvent::new(-0.6).at(100.0, 100.0));
    rt.frame(0.0);
    let notch_down = rt.state.prefs.zoom;

    let ctrl = |rt: &mut Runtime<State>, c: char| {
        rt.key(KeyEvent {
            key: Key::Command(c),
            mods: Mods {
                cmd: true,
                ctrl: true,
                ..Mods::default()
            },
        });
        rt.frame(0.0);
        rt.state.prefs.zoom
    };
    let keyed = [ctrl(&mut rt, '='), ctrl(&mut rt, '+'), ctrl(&mut rt, '-')];
    let reset = ctrl(&mut rt, '0');

    support::reset_deck_env();
    drop(held);
    let _ = std::fs::remove_dir_all(&dir);
    assert_eq!(before, 1.0);
    assert_eq!(stepped, 1.1, "one notch up is one step");
    assert_eq!(saved, 1.1, "the step is written");
    assert_eq!(notch_down, 1.0, "one notch down is one step");
    assert_eq!(keyed, [1.1, 1.25, 1.1], "Ctrl+=, Ctrl++ up, Ctrl+- down");
    assert_eq!(reset, 1.0, "Ctrl+0 resets");
}

// rune-read-receipts S4: Ctrl+, and Ctrl+. press the thread head's ‹ and › (spec 8, 9).

/// Three open questions on one scratch deck, as the deck lists them.
fn three_threads() -> (support::Scratch, Vec<String>) {
    let deck = support::Scratch::start();
    let ids = (0..3)
        .map(|_| support::question(&deck, "C:/work/alpha"))
        .collect();
    (deck, ids)
}

/// The whole window on `query`, its view the scratch deck's own, with the window's key route.
fn deck_window(deck: &support::Scratch, query: Query) -> Runtime<State> {
    let client = support::client_for(deck);
    let state = State {
        view: client.view(&query).expect("the scratch deck's view"),
        query,
        ..State::default()
    };
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.on_key = app::spec().on_key;
    rt.frame(0.0);
    rt.frame(1.0);
    rt
}

fn on_thread(id: &str) -> Query {
    Query {
        screen: "thread".into(),
        ..at(id)
    }
}

/// The id the open thread's nav names for `side`, "prev" or "next", as the deck's view sent it.
fn step(rt: &Runtime<State>, side: &str) -> Option<String> {
    rt.state.view.regions["thread"]["nav"][side]["id"]
        .as_str()
        .map(str::to_string)
}

/// Ctrl+`c` as Windows sends it: Ctrl held, so `cmd` too, and the key a `Command`.
fn ctrl(rt: &mut Runtime<State>, c: char) {
    rt.key(KeyEvent {
        key: Key::Command(c),
        mods: Mods {
            cmd: true,
            ctrl: true,
            ..Mods::default()
        },
    });
    rt.frame(0.0);
}

/// The thread with something on both sides, or on `side` only at an end.
fn open_with(deck: &support::Scratch, ids: &[String], prev: bool, next: bool) -> Runtime<State> {
    ids.iter()
        .map(|id| deck_window(deck, on_thread(id)))
        .find(|rt| step(rt, "prev").is_some() == prev && step(rt, "next").is_some() == next)
        .expect("a thread with that nav")
}

#[test]
fn ctrl_period_walks_forward_from_the_reply_box() {
    let (deck, ids) = three_threads();
    let mut rt = open_with(&deck, &ids, true, true);
    let (here, next) = (rt.state.query.id.clone(), step(&rt, "next"));
    focus(&mut rt, "reply-text");
    let held = rt
        .elements()
        .into_iter()
        .find(|e| e.focused)
        .and_then(|e| e.key);
    assert_eq!(held.as_deref(), Some("reply-text"), "the box holds focus");
    ctrl(&mut rt, '.');
    assert_ne!(next, here);
    assert_eq!(rt.state.query.id, next, "Ctrl+. opens the next thread");
    assert_eq!(rt.state.query.screen, "thread");
}

#[test]
fn ctrl_comma_walks_back() {
    let (deck, ids) = three_threads();
    let mut rt = open_with(&deck, &ids, true, true);
    let (here, prev) = (rt.state.query.id.clone(), step(&rt, "prev"));
    ctrl(&mut rt, ',');
    assert_ne!(prev, here);
    assert_eq!(rt.state.query.id, prev, "Ctrl+, opens the previous thread");
}

#[test]
fn nothing_at_an_end_or_on_home() {
    let (deck, ids) = three_threads();
    let mut rt = open_with(&deck, &ids, false, true);
    let first = rt.state.query.clone();
    ctrl(&mut rt, ',');
    assert_eq!(rt.state.query, first, "Ctrl+, at the first thread stays");

    let mut rt = deck_window(&deck, Query::default());
    for c in [',', '.'] {
        ctrl(&mut rt, c);
        assert_eq!(rt.state.query, Query::default(), "Ctrl+{c} on home stays");
    }
}

/// F42: the press that opened the thread leaves focus on the card's title, and Escape and Left still go back; a
/// question open in the reply box keeps Left.
#[test]
fn escape_and_left_leave_a_thread_opened_by_a_press() {
    let (deck, ids) = three_threads();
    let id = &ids[0];
    for key in [Key::Escape, Key::Left] {
        let mut rt = deck_window(&deck, Query::default());
        let (x, y) = rt.find(&format!("card-{id}-title")).expect("the title");
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(0.0);
        assert_eq!(rt.state.query.id.as_ref(), Some(id), "the press opens it");
        let view = support::client_for(&deck).view(&on_thread(id));
        rt.update(|s, _| s.view = view.expect("the thread's view"));
        rt.frame(1.0);
        key_down(&mut rt, key.clone());
        assert_eq!(rt.state.query, Query::default(), "{key:?} goes back");
    }

    let mut rt = deck_window(&deck, on_thread(id));
    focus(&mut rt, "close");
    key_down(&mut rt, Key::Enter);
    assert!(rt.state.regions.reply.confirming.is_some(), "Close asks");
    key_down(&mut rt, Key::Tab);
    assert!(rt.has_focus());
    key_down(&mut rt, Key::Left);
    assert_eq!(
        rt.state.query,
        on_thread(id),
        "Left leaves an open question"
    );
}

// archive-speed S6: no screen draws another screen's regions.

/// A window on `query` that still holds the thread view's regions (the old view, mid-visit).
fn old_thread_view(query: Query) -> State {
    let mut view = View {
        screen: "thread".into(),
        seq: 1,
        ..View::default()
    };
    view.regions.insert(
        "thread".into(),
        json!({
            "title": "Which port?",
            "kindLine": { "accent": "plain", "state": "waiting", "tone": "unacknowledged",
                "kind": "question", "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
            "nav": { "code": "D1", "position": "1/4", "run": "C:/work/alpha" },
            "body": "Fixture.",
            "messages": []
        }),
    );
    view.regions
        .insert("reply".into(), json!({ "mode": "reply" }));
    State {
        view,
        query,
        ..State::default()
    }
}

fn on_screen(screen: &str) -> Query {
    Query {
        screen: screen.into(),
        ..Query::default()
    }
}

#[test]
fn from_a_thread_to_the_archive_draws_nothing_old() {
    let s = old_thread_view(on_screen("archive"));
    assert!(app::centre_region(&s, "thread").is_null());
    let rt = drawn(s);
    for key in ["kind", "thread-back", "thread-head"] {
        assert!(
            rt.elements().iter().all(|e| e.key.as_deref() != Some(key)),
            "the old thread's {key} is drawn on the archive"
        );
    }
}

/// On a real scratch deck: from an open thread, Archive is pressed and no frame until the archive's
/// view lands draws the thread's head.
#[test]
fn pressing_archive_in_a_thread_never_draws_the_thread_head() {
    let deck = support::Scratch::start();
    let id = support::question(&deck, "C:/work/alpha");
    let mut rt = support::live_window(&deck);
    app::go(&mut rt.state, on_thread(&id));
    support::frame_until(&mut rt, "the thread's view", |rt| {
        rt.state.view.screen == "thread" && rt.find("thread-head").is_some()
    });

    let (x, y) = rt.find("edge-archive").expect("the Archive tab");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    let old = |rt: &Runtime<State>| {
        rt.elements().iter().any(|e| {
            !e.exiting
                && matches!(
                    e.key.as_deref(),
                    Some("thread-head" | "thread-back" | "kind")
                )
        })
    };
    rt.frame(0.0);
    assert_eq!(rt.state.query.screen, "archive");
    assert!(
        !old(&rt),
        "the old thread's head is drawn on the first frame"
    );
    support::frame_until(&mut rt, "the archive's view", |rt| {
        assert!(!old(rt), "the old thread's head is drawn mid-visit");
        rt.state.view.screen == "archive"
    });
}

#[test]
fn from_a_thread_to_home_draws_no_old_body() {
    let s = old_thread_view(on_screen("home"));
    assert!(app::centre_region(&s, "thread").is_null());
    assert!(app::centre_region(&s, "reply").is_null());
}

#[test]
fn thread_to_thread_is_unchanged() {
    let s = old_thread_view(on_screen("thread"));
    assert!(!app::centre_region(&s, "thread").is_null());
    assert!(!app::centre_region(&s, "reply").is_null());
    assert!(app::centre_region(&s, "absent").is_null());
}
