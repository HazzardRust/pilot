//! rune-deck-ui S8: a thread drawn whole from a real scratch deck's view, and Escape or ← going
//! back to the deck that owns it (L7: the view is the daemon's, recorded by a real read).

use crate::support;

use pilot_deck::app::State;
use pilot_deck::client::{Client, Query, View};
use pilot_deck::live::{self, Feed};
use pilot_deck::regions;
use std::sync::{Arc, mpsc};
use std::time::Duration;

use rune::{Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use support::thread_only;

fn press(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(0.0);
}

#[test]
fn a_thread_reads_whole_and_escape_or_left_goes_back_to_its_deck() {
    let deck = support::Scratch::start();
    deck.post("Which port?", "C:/work/alpha");
    let secret = std::fs::read_to_string(deck.dir.join("deck.secret")).expect("the secret");
    let listed: serde_json::Value = ureq::get(format!("{}/api/items", deck.url))
        .header("Authorization", format!("Bearer {}", secret.trim()))
        .call()
        .expect("the scratch deck's items")
        .body_mut()
        .read_json()
        .expect("json");
    let id = listed["items"][0]["id"]
        .as_str()
        .expect("an id")
        .to_string();

    let held = support::ENV
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // SAFETY: every test that touches the environment holds `support::ENV`.
    unsafe {
        std::env::set_var("PILOT_DECK_DIR", &deck.dir);
        std::env::set_var("PILOT_DECK_PORT", deck.port.to_string());
    }
    let query = Query {
        screen: "thread".into(),
        id: Some(id),
        ..Query::default()
    };
    let view = Client::from_env()
        .and_then(|client| client.view(&query))
        .expect("the thread's view");
    let owner = view.regions["thread"]["nav"]["run"]
        .as_str()
        .expect("the owning deck")
        .to_string();

    for key in [Key::Escape, Key::Left] {
        let mut rt = Runtime::new(
            State {
                view: view.clone(),
                query: query.clone(),
                ..State::default()
            },
            thread_only,
            (1280.0, 800.0),
            Env::new(true, 1.0),
        );
        rt.frame(0.0);
        let texts: Vec<String> = rt
            .elements()
            .into_iter()
            .filter_map(|element| element.text)
            .collect();
        for said in ["Which port?", "A or B", "QUESTION", "POSTED"] {
            assert!(
                texts.iter().any(|text| text.contains(said)),
                "no {said:?} among {texts:?}"
            );
        }

        press(&mut rt, Key::Tab);
        press(&mut rt, key.clone());
        assert_eq!(
            rt.state.query,
            Query {
                screen: "home".into(),
                run: Some(owner.clone()),
                ..Query::default()
            },
            "{key:?} goes back to the deck that owns the thread"
        );
    }

    escape_and_left_go_back_with_nothing_focused(&view, &query, &owner);
    a_key_typed_into_a_field_is_not_stolen(&view, &query);
    a_back_press_survives_the_next_live_refetch(&deck, query);
    a_move_reads_the_next_thread_at_once(&deck);
    support::reset_deck_env();
    drop(held);
}

fn thread_ids(deck: &support::Scratch) -> Vec<String> {
    let secret = std::fs::read_to_string(deck.dir.join("deck.secret")).expect("the secret");
    let listed: serde_json::Value = ureq::get(format!("{}/api/items", deck.url))
        .header("Authorization", format!("Bearer {}", secret.trim()))
        .call()
        .expect("items")
        .body_mut()
        .read_json()
        .expect("json");
    listed["items"]
        .as_array()
        .expect("items")
        .iter()
        .map(|item| item["id"].as_str().expect("an id").to_string())
        .collect()
}

/// Spec 14: the arrow draws the next thread with no write to the deck between; and a view read
/// for the thread just left is not drawn on the next one.
fn a_move_reads_the_next_thread_at_once(deck: &support::Scratch) {
    deck.post("Second thread?", "C:/work/alpha");
    let ids = thread_ids(deck);
    assert!(ids.len() >= 2, "two threads: {ids:?}");
    let client = Client::from_env().expect("a loopback client");
    let at = |id: &str| Query {
        screen: "thread".into(),
        id: Some(id.to_string()),
        ..Query::default()
    };
    let first_query = at(&ids[0]);
    let first = client.view(&first_query).expect("the first thread");
    let (woke, wakes) = mpsc::channel();
    let inbox = live::start(
        client,
        first_query.clone(),
        Arc::new(move || {
            let _ = woke.send(());
        }),
    );
    let mut rt = Runtime::new(
        State {
            view: first.clone(),
            query: first_query,
            live: Some(inbox.clone()),
            ..State::default()
        },
        thread_only,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);
    // The connect's own refetch is for the thread being left; let it land, then move.
    wakes.recv_timeout(Duration::from_secs(3)).expect("connect");
    let arrow = rt
        .elements()
        .into_iter()
        .find(|element| element.role == "link" && element.key.as_deref() != Some("thread-back"))
        .expect("the thread's arrow is drawn");
    let (x, y) = (
        arrow.rect[0] + arrow.rect[2] / 2.0,
        arrow.rect[1] + arrow.rect[3] / 2.0,
    );
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
    let nav = &first.regions["thread"]["nav"];
    let next = rt.state.query.id.clone().expect("a thread id");
    assert!(
        [&nav["prev"]["id"], &nav["next"]["id"]]
            .iter()
            .any(|neighbour| neighbour.as_str() == Some(next.as_str())),
        "the arrow went to a neighbour: {next} of {nav}"
    );
    // No write to the deck from here: only the move can bring the next thread's view.
    let moved = loop {
        wakes
            .recv_timeout(Duration::from_secs(3))
            .expect("the move's own view");
        if let Some(Feed::View(view)) = inbox.take() {
            break view;
        }
    };
    let second_title = Client::from_env()
        .and_then(|client| client.view(&at(&next)))
        .expect("the second")
        .regions["thread"]["title"]
        .as_str()
        .expect("a title")
        .to_string();
    assert_eq!(
        moved.regions["thread"]["title"].as_str(),
        Some(second_title.as_str())
    );
}

fn window(view: &View, query: &Query, draw: fn(&State, &mut Cx<State>) -> El) -> Runtime<State> {
    let mut rt = Runtime::new(
        State {
            view: view.clone(),
            query: query.clone(),
            ..State::default()
        },
        draw,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    // The window's own key route, as `app::spec` wires it.
    rt.on_key = pilot_deck::app::spec().on_key;
    rt.frame(0.0);
    rt
}

/// A thread just opened has no focus, so its own handler hears nothing until a Tab; the window's
/// route must take the back keys then.
fn escape_and_left_go_back_with_nothing_focused(view: &View, query: &Query, owner: &str) {
    for key in [Key::Escape, Key::Left] {
        let mut rt = window(view, query, thread_only);
        assert!(!rt.has_focus(), "a thread just opened holds no focus");
        press(&mut rt, key.clone());
        assert_eq!(
            rt.state.query,
            Query {
                screen: "home".into(),
                run: Some(owner.to_string()),
                ..Query::default()
            },
            "{key:?} with no Tab goes back to the deck that owns the thread"
        );
    }
}

fn thread_and_field(s: &State, cx: &mut Cx<State>) -> El {
    rune::col().child(thread_only(s, cx)).child(
        rune::text_input(&s.regions.reply.draft, rune::tok::type_::BODY)
            .key("field")
            .label("Reply")
            .on_edit(|s: &mut State| &mut s.regions.reply.draft),
    )
}

fn a_key_typed_into_a_field_is_not_stolen(view: &View, query: &Query) {
    let mut rt = window(view, query, thread_and_field);
    // The thread is the first stop, its back arrow the second, the field the third.
    press(&mut rt, Key::Tab);
    press(&mut rt, Key::Tab);
    press(&mut rt, Key::Tab);
    assert!(rt.has_focus(), "focus is on a stop");
    press(&mut rt, Key::Left);
    assert_eq!(
        &rt.state.query, query,
        "← in a field moves the caret and does not go back"
    );
}

/// The live reader refetches for what the window last asked, so a nav press must tell it, or the
/// next `changed` would draw the thread's view over the deck the press went back to. Run from the
/// test above, which alone sets the client's address.
fn a_back_press_survives_the_next_live_refetch(deck: &support::Scratch, query: Query) {
    let client = Client::from_env().expect("a loopback client");
    let (woke, wakes) = mpsc::channel();
    let inbox = live::start(
        client,
        query.clone(),
        Arc::new(move || {
            let _ = woke.send(());
        }),
    );
    let next = || loop {
        wakes
            .recv_timeout(Duration::from_secs(3))
            .expect("a feed within the budget");
        match inbox.take() {
            Some(Feed::View(view)) => return view,
            Some(Feed::Down) => panic!("the scratch deck read as down"),
            None => {}
        }
    };
    let first = next();
    let mut rt = Runtime::new(
        State {
            view: first,
            query,
            live: Some(inbox.clone()),
            ..State::default()
        },
        thread_only,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);

    press(&mut rt, Key::Tab);
    press(&mut rt, Key::Escape);
    assert_eq!(rt.state.query.screen, "home");
    deck.heartbeat("agent-live-1", "C:/work/alpha");
    let after = next();

    assert!(
        after.regions.get("thread").is_none_or(|t| t.is_null()),
        "the refetch was for the thread again: {:?}",
        after.regions.get("thread")
    );
}

/// A thread drawn from a view written here, at `width`, so the kind line's length is the test's.
fn drawn(state: &str, owner: &str, width: f32) -> Runtime<State> {
    drawn_after(state, owner, width, &[])
}

/// `drawn`, opened after the window has been on each of `steps` in turn from the overview.
fn drawn_after(state: &str, owner: &str, width: f32, steps: &[Query]) -> Runtime<State> {
    let thread = serde_json::json!({
        "title": "Which port?",
        "kindLine": { "accent": "plain", "state": state, "tone": "unacknowledged", "kind": "question",
            "at": "2026-11-21T11:20:00Z", "owner": owner },
        "nav": { "code": "D1", "position": "1/4", "run": "C:/work/alpha" },
        "body": "Fixture.",
        "messages": [
            { "by": "pilot:pilot-qa", "at": "2026-11-21T11:21:00Z", "text": "From qa." },
            { "by": "pilot", "at": "2026-11-21T11:22:00Z", "text": "From the pilot." },
            { "by": "you", "at": "2026-11-21T11:23:00Z", "text": "From you." }
        ]
    });
    let mut view = View::default();
    view.regions.insert("thread".into(), thread);
    let mut s = State::default();
    for step in steps {
        pilot_deck::app::go(&mut s, step.clone());
    }
    s.view = view;
    let mut rt = Runtime::new(s, thread_only, (width, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

fn rect_of(rt: &Runtime<State>, words: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|e| e.text.as_deref() == Some(words))
        .unwrap_or_else(|| panic!("{words:?} is drawn"))
        .rect
}

fn centre_y(r: [f32; 4]) -> f32 {
    r[1] + r[3] / 2.0
}

/// The user, 2026-11-21: "the threads need a back navigation arrow". At the header's start, as the
/// HTML deck's `a.back`: back to the deck page behind the thread, else to the deck that owns it,
/// never back into another thread; the nav stays on the header's centre.
#[test]
fn the_back_arrow_leaves_the_thread_as_the_html_deck_does() {
    let thread = |id: &str| Query {
        id: Some(id.into()),
        ..Query::default()
    };
    let tab = Query {
        run: Some("C:/work/other".into()),
        ..Query::default()
    };
    let owner = Query {
        run: Some("C:/work/alpha".into()),
        ..Query::default()
    };
    for (from, to) in [
        (vec![tab.clone(), thread("itm_a")], tab.clone()),
        (vec![thread("itm_a"), thread("itm_b")], owner.clone()),
        (vec![], owner.clone()),
    ] {
        let mut rt = drawn_after("waiting on you", "pilot", 1280.0, &from);
        let (x, y) = rt.find("thread-back").expect("a back arrow");
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(0.0);
        assert_eq!(rt.state.query, to, "after {from:?}");
    }

    let rt = drawn("waiting on you", "pilot", 1280.0);
    let key = |k: &str| {
        rt.elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(k))
            .unwrap_or_else(|| panic!("no {k}"))
            .rect
    };
    let (arrow, kind, nav, page) = (key("thread-back"), key("kind"), key("nav"), key("thread"));
    assert!(
        arrow[0] + arrow[2] <= kind[0],
        "arrow {arrow:?}, kind {kind:?}"
    );
    let centre = |r: [f32; 4]| r[0] + r[2] / 2.0;
    assert!(
        (centre(nav) - centre(page)).abs() <= 0.5,
        "nav {nav:?}, page {page:?}"
    );
}

/// The status is body text under the 16 px title, as on the page (rune-web-parity spec 10, in place of the
/// user's 2026-11-21 "as big as what is above it"), with the rest of that line kept centred. Since rune-polish S11 a status too long for the
/// header stays on its one line, cut with "…" and whole on hover, rather than wrapping.
#[test]
fn the_kind_line_is_body_text_and_holds_one_line_with_the_nav_centred() {
    let rt = drawn("not picked up yet", "pilot", 1280.0);
    let state = rect_of(&rt, "NOT PICKED UP YET");
    let line = pilot_deck::theme::type_::BODY.line_height;
    assert!(
        (state[3] - line).abs() < 0.5,
        "the status is {} tall, body text {line}",
        state[3]
    );

    let long = "not picked up yet by anyone on the crew, this long status runs past its line";
    let rt = drawn(long, "pilot", 640.0);
    let kind = rt
        .elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some("kind"))
        .expect("the kind line")
        .rect;
    assert!(
        kind[3] < 1.5 * line,
        "a long kind line holds one line: {} tall",
        kind[3]
    );
    let cut = rt
        .elements()
        .into_iter()
        .find(|e| e.text.as_deref() == Some(long.to_uppercase().as_str()))
        .expect("the long status");
    assert_eq!(cut.help.as_deref(), Some(long), "the whole status on hover");
    assert!(
        cut.rect[0] + cut.rect[2] <= kind[0] + kind[2] + 0.5,
        "the status {:?} runs out of the kind line {kind:?}",
        cut.rect
    );
    let short = rect_of(&rt, "D1");
    assert!(short[2] < 20.0, "a short code is widened: {short:?}");
    for words in ["D1", "1/4"] {
        let at = centre_y(rect_of(&rt, words));
        assert!(
            (at - centre_y(kind)).abs() < 1.0,
            "{words} sits at {at}, the kind line's centre at {}",
            centre_y(kind)
        );
    }
}

/// rune-polish spec 5: a ticket line too long for the header stops in "…" before `‹ D3 ›`, its whole
/// text on hover, and the nav keeps the place and width a short one leaves it.
#[test]
fn the_kind_line_stops_before_the_nav() {
    let window = |standing: &str| {
        let thread = serde_json::json!({
            "title": "Which port?",
            "kindLine": { "accent": "plain", "state": "waiting on you", "tone": "unacknowledged",
                "kind": "question", "at": "2026-11-21T11:20:00Z", "owner": "pilot", "standing": standing },
            "nav": { "code": "D3", "position": "1/4", "run": "C:/work/alpha", "prev": { "id": "itm_0000000000a1" } },
            "body": "Fixture.",
        });
        let mut s = State {
            query: Query {
                screen: "thread".into(),
                id: Some("itm_0000000000a2".into()),
                ..Query::default()
            },
            ..State::default()
        };
        s.view.screen = "thread".into();
        s.view.regions.insert("thread".into(), thread);
        let mut rt = Runtime::new(
            s,
            pilot_deck::app::view,
            (800.0, 800.0),
            Env::new(true, 1.0),
        );
        rt.frame(0.0);
        rt.frame(1.0);
        rt
    };
    let key = |rt: &Runtime<State>, k: &str| {
        rt.elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(k) && !e.exiting)
            .unwrap_or_else(|| panic!("no {k}"))
    };
    let title = format!(
        "{} building",
        "A ticket title that runs on and on ".repeat(4)
    );
    assert!(title.len() >= 120);
    let (short, long) = (window("Short building"), window(&title));
    let (kind, nav) = (key(&long, "kind").rect, key(&long, "nav").rect);
    assert!(
        kind[0] + kind[2] <= nav[0],
        "the kind line {kind:?} runs into the nav {nav:?}"
    );
    assert_eq!(nav, key(&short, "nav").rect, "the nav moved or shrank");
    let shown = long
        .elements()
        .into_iter()
        .find(|e| e.help.as_deref() == Some(title.as_str()))
        .expect("the whole ticket line on hover");
    assert!(
        shown.rect[0] + shown.rect[2] <= nav[0],
        "the ticket line {:?} overruns the nav {nav:?}",
        shown.rect
    );
}

/// rune-polish S11: the real window, 800×800 with the first start's side panes open and a deck
/// named for its worktree. The ticket line gives way first, then the nav's centring, then the code
/// (cut with "…", whole on hover), then the state (whole on hover); the arrows and X/N stay
/// whole, and the kind line keeps its one line before the nav.
#[test]
fn the_kind_line_holds_in_the_real_window() {
    let code = "pilot-feat-rune-polish-s11";
    let standing = format!(
        "{} building",
        "A ticket title that runs on and on ".repeat(4)
    );
    // A recent stamp, so the time is as short as it reads in use ("4m"), not a fixture's old age.
    let at = iso_at(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("after the epoch")
            .as_secs(),
        240,
    );
    let named = |code: &str, width: f32| {
        let thread = serde_json::json!({
            "title": "Which port?",
            "kindLine": { "accent": "plain", "state": "waiting on you", "tone": "unacknowledged",
                "kind": "question", "at": at, "owner": "pilot", "standing": standing },
            "nav": { "code": code, "position": "12/14", "run": "C:/work/alpha",
                "prev": { "id": "itm_0000000000a1" }, "next": { "id": "itm_0000000000a3" } },
            "body": "Fixture.",
        });
        let mut s = State {
            query: Query {
                screen: "thread".into(),
                id: Some("itm_0000000000a2".into()),
                ..Query::default()
            },
            ..State::default()
        };
        s.view.screen = "thread".into();
        s.view.regions.insert("thread".into(), thread);
        let mut rt = Runtime::new(
            s,
            pilot_deck::app::view,
            (width, 800.0),
            Env::new(true, 1.0),
        );
        for t in [0.0, 1.0, 2.0] {
            rt.frame(t);
        }
        rt
    };
    let window = |width: f32| named(code, width);
    let (wide, rt) = (window(1280.0), window(800.0));
    let all = rt.elements();
    let live = |k: &str| {
        all.iter()
            .find(|e| e.key.as_deref() == Some(k) && !e.exiting)
            .unwrap_or_else(|| panic!("no {k}"))
            .rect
    };
    let side = live("side");
    assert!(side[2] > 100.0, "the side panes are open: {side:?}");
    let (kind, nav) = (live("kind"), live("nav"));
    assert!(
        kind[0] + kind[2] <= nav[0],
        "the kind line {kind:?} runs into the nav {nav:?}"
    );
    // Between the two, on one line or wrapped, no word of the kind line reaches the nav, however long the code.
    for width in [900.0, 1000.0, 1100.0, 1200.0] {
        let rt = named(&code.repeat(3), width);
        let nav = rect_of(&rt, "‹");
        for words in ["WAITING ON YOU", "QUESTION", "PILOT"] {
            let r = rect_of(&rt, words);
            assert!(
                r[0] + r[2] <= nav[0],
                "{words} {r:?} runs into the nav {nav:?} at {width}"
            );
        }
    }
    // Each part of the kind line inside it on its one line, on the state's centre: the state, kind,
    // time (found by its whole stamp on hover) and owner, each the one in the header.
    let head = live("thread-head");
    let in_head = |e: &&rune::runtime::ElementInfo| {
        !e.exiting && e.rect[1] >= head[1] - 0.5 && e.rect[1] + e.rect[3] <= head[1] + head[3] + 0.5
    };
    let part = |found: &dyn Fn(&rune::runtime::ElementInfo) -> bool, name: &str| {
        all.iter()
            .filter(in_head)
            .find(|e| found(e))
            .unwrap_or_else(|| panic!("no {name} in the header"))
    };
    let state = part(&|e| e.text.as_deref() == Some("WAITING ON YOU"), "state");
    assert_eq!(
        state.help.as_deref(),
        Some("waiting on you"),
        "the whole state on hover"
    );
    for (name, e) in [
        ("state", state),
        (
            "kind",
            part(&|e| e.text.as_deref() == Some("QUESTION"), "kind"),
        ),
        (
            "time",
            part(&|e| e.help.as_deref() == Some(at.as_str()), "time"),
        ),
        (
            "owner",
            part(&|e| e.text.as_deref() == Some("PILOT"), "owner"),
        ),
    ] {
        let r = e.rect;
        assert!(
            r[0] >= kind[0] - 0.5 && r[0] + r[2] <= kind[0] + kind[2] + 0.5,
            "the {name} {r:?} is out of the kind line {kind:?}"
        );
        assert!(
            (centre_y(r) - centre_y(state.rect)).abs() < 1.0,
            "the {name} {r:?} is off the kind line's first line {:?}",
            state.rect
        );
    }
    // Both gave way to hold it: the state is cut, the code at its least.
    let code_at = |rt: &Runtime<State>| {
        rt.elements()
            .into_iter()
            .find(|e| e.help.as_deref() == Some(code))
            .expect("the whole code on hover")
    };
    let shown = code_at(&rt);
    assert!(
        state.rect[2] < rect_of(&wide, "WAITING ON YOU")[2],
        "the state is not cut: {:?}",
        state.rect
    );
    assert!(
        shown.rect[2] <= 65.0,
        "the code is not cut: {:?}",
        shown.rect
    );
    // At 1280 the ticket line gives way first: it shows in part and the code is whole.
    let (whole_code, ticket) = (
        code_at(&wide).rect,
        wide.elements()
            .into_iter()
            .find(|e| e.help.as_deref() == Some(standing.as_str()))
            .expect("the ticket line")
            .rect,
    );
    // The code's whole width in the fonts these windows draw with, `Runtime::new`'s own text system.
    // A bare `measure` takes the fonts of whichever window was opened last in the process, and a test
    // on another thread opening the app's could measure it in another face.
    let full = rune::text::lend(&mut rune::text::TextSystem::default(), || {
        rune::text::measure(code, &[], pilot_deck::theme::type_::BODY.mono(), None).0
    });
    assert!(
        ticket[2] > 0.0 && (whole_code[2] - full).abs() <= 0.5,
        "at 1280 the ticket line {ticket:?} and the code {whole_code:?}, whole {full}"
    );
    // A repository's name of a few letters is whole at both widths.
    for short in ["kettle", "deckhand"] {
        let widths = [1280.0, 800.0].map(|w| rect_of(&named(short, w), short)[2]);
        assert!(
            (widths[0] - widths[1]).abs() < 0.5,
            "{short} is cut at 800: {widths:?}"
        );
    }
    for glyph in ["‹", "›", "12/14"] {
        let (at, whole) = (rect_of(&rt, glyph), rect_of(&wide, glyph));
        assert!(
            (at[2] - whole[2]).abs() < 0.5 && at[2] > 0.0,
            "{glyph} is cut: {at:?}, whole {whole:?}"
        );
    }
    let (prev, next) = (rect_of(&rt, "‹"), rect_of(&rt, "›"));
    assert!(
        prev[0] + prev[2] <= shown.rect[0] && shown.rect[0] + shown.rect[2] <= next[0],
        "the code {:?} runs over its arrows {prev:?} {next:?}",
        shown.rect
    );
    let xn = rect_of(&rt, "12/14");
    assert!(
        xn[0] + xn[2] <= head[0] + head[2] + 0.5,
        "X/N {xn:?} runs out of the header {head:?}"
    );
}

/// rune-polish S11: a closed thread's Reopen is a button its label's size, not a bar as wide as
/// the reply column it sits in.
#[test]
fn reopen_is_a_button() {
    let id = "itm_0000000000a2";
    let mut s = State {
        query: Query {
            screen: "thread".into(),
            id: Some(id.into()),
            ..Query::default()
        },
        ..State::default()
    };
    s.view.screen = "thread".into();
    s.view.regions.insert(
        "reply".into(),
        serde_json::json!({ "mode": "reopen", "id": id, "options": [] }),
    );
    let mut rt = Runtime::new(
        s,
        pilot_deck::app::view,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    rt.frame(1.0);
    let rect = |k: &str| {
        rt.elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(k) && !e.exiting)
            .unwrap_or_else(|| panic!("no {k}"))
            .rect
    };
    let (reopen, column) = (rect("reopen"), rect("reply"));
    assert!(
        reopen[2] < column[2],
        "Reopen {reopen:?} is stretched across its column {column:?}"
    );
}

/// steps-in-previews spec 3: a steps thread opened in Rune lists its steps, numbered, with one Done
/// that closes it and its ticket at one press, no confirm (L5, L6).
#[test]
fn a_steps_thread_lists_its_steps_and_done_closes_it_and_its_ticket() {
    let deck = support::Scratch::start();
    let id = support::seed_steps(&deck, "C:/work/alpha", 3);
    let client = support::client_for(&deck);
    let query = Query {
        screen: "thread".into(),
        id: Some(id.clone()),
        ..Query::default()
    };
    let view = client.view(&query).expect("the thread's view");
    let mut state = State {
        view,
        query,
        ..State::default()
    };
    state.pending.deck = Some(Arc::new(client));
    let mut rt = Runtime::new(state, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);

    let keyed = |rt: &Runtime<State>, prefix: &str| {
        rt.elements()
            .into_iter()
            .filter(|e| e.key.as_deref().is_some_and(|k| k.starts_with(prefix)))
            .collect::<Vec<_>>()
    };
    let rows: Vec<String> = keyed(&rt, "step-")
        .into_iter()
        .filter_map(|e| e.text)
        .collect();
    assert_eq!(
        rows,
        [
            "1. Step 1 by hand.",
            "2. Step 2 by hand.",
            "3. Step 3 by hand."
        ],
        "the numbered steps"
    );
    let done = keyed(&rt, "steps-done");
    assert_eq!(done.len(), 1, "one Done");
    let at = done[0].rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);

    let start = std::time::Instant::now();
    let steps = loop {
        let steps = support::item(&deck, &id);
        if steps["resolvedAt"].is_string() || start.elapsed() > Duration::from_secs(3) {
            break steps;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    assert!(
        steps["resolvedAt"].is_string(),
        "the thread is closed: {steps}"
    );
    let ticket = support::item(&deck, steps["ticket"].as_str().expect("its ticket"));
    assert_eq!(ticket["state"], "closed", "and its ticket: {ticket}");
}

/// The user, 2026-11-21: "the agent needs to be colour coded same as the html version", each crew
/// kind in its `--by-*` colour (deck.css), the owner on the kind line and a message's byline.
#[test]
fn an_agent_name_is_drawn_in_its_own_colour() {
    let by = pilot_deck::theme::tokens(true).by;
    let rt = drawn("waiting on you", "qa", 1280.0);
    // A name alone in capitals (the owner) or a byline, `<name> · <time>`, the time in the name's ink.
    let ink = |name: &str| {
        rt.elements()
            .into_iter()
            .filter(|e| {
                e.text.as_deref().is_some_and(|t| {
                    t == name.to_uppercase() || t.starts_with(&format!("{name} · "))
                })
            })
            .map(|e| e.text_color.expect("an ink"))
            .collect::<Vec<_>>()
    };
    assert_eq!(ink("qa"), vec![by.qa, by.qa], "the owner and qa's byline");
    assert_eq!(ink("pilot"), vec![by.pilot], "the pilot's byline");
    assert_eq!(ink("you"), vec![pilot_deck::theme::tokens(true).quiet]);
}

/// rune-polish S9 (spec 12, A4): a title the view put in place of an id is a link, and pressing it opens
/// that thread in the window. The title carries brackets and a backslash, so it is also the escape read
/// by rune-kit's own parser: one link, its destination the thread.
#[test]
fn pressing_an_inline_title_opens_its_thread() {
    let deck = support::Scratch::start();
    let named = support::id_in(&support::tool(
        &deck,
        "deck_post",
        serde_json::json!({ "kind": "question", "title": "a [b] \\c", "body": "A or B", "repo": "C:/work/alpha", "author": "" }),
    ));
    let citing = support::id_in(&support::tool(
        &deck,
        "deck_post",
        serde_json::json!({ "kind": "question", "title": "Citing", "body": format!("From analysis {named}."), "repo": "C:/work/alpha", "author": "" }),
    ));
    let query = Query {
        screen: "thread".into(),
        id: Some(citing.clone()),
        ..Query::default()
    };
    let view = support::client_for(&deck)
        .view(&query)
        .expect("the citing thread's view");
    let mut rt = Runtime::new(
        State {
            view,
            query,
            ..State::default()
        },
        thread_only,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);
    let to = format!("/thread/{named}");
    let links: Vec<_> = rt
        .elements()
        .into_iter()
        .filter(|e| e.role == "link" && e.key.as_deref() == Some(to.as_str()))
        .collect();
    assert_eq!(links.len(), 1, "one link to the named thread: {links:?}");
    let link = &links[0];
    let (x, y) = (
        link.rect[0] + link.rect[2] / 2.0,
        link.rect[1] + link.rect[3] / 2.0,
    );
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
    assert_eq!(rt.state.query.screen, "thread");
    assert_eq!(
        rt.state.query.id.as_deref(),
        Some(named.as_str()),
        "the press opened the named thread"
    );
}

/// rune-read-receipts S1 (spec 3): a delivered reply draws its receipt under itself, as the view's
/// `seen` ({ by, at }, `seenOf`) words it; a reply with none draws none.
#[test]
fn a_delivered_reply_draws_seen_by_under_it() {
    let thread = serde_json::json!({
        "title": "Which port?",
        "kindLine": { "accent": "plain", "state": "pilot", "tone": "pilot", "kind": "question",
            "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
        "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
        "body": "Fixture.",
        "messages": [
            { "by": "you", "at": "2026-11-21T11:23:00Z", "text": "Taken.",
              "seen": { "by": ["pilot"], "at": "2026-11-21T11:24:00Z" } },
            { "by": "you", "at": "2026-11-21T11:25:00Z", "text": "Both took it.",
              "seen": { "by": ["qa", "pilot"], "at": "2026-11-21T11:26:00Z" } },
            { "by": "you", "at": "2026-11-21T11:27:00Z", "text": "Not yet." }
        ]
    });
    let mut view = View::default();
    view.regions.insert("thread".into(), thread);
    let s = State {
        view,
        ..State::default()
    };
    let mut rt = Runtime::new(s, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let seen: Vec<String> = rt
        .elements()
        .into_iter()
        .filter_map(|e| e.text)
        .filter(|t| t.starts_with("Seen by"))
        // The age moves with the clock; the receipt's words are what is pinned.
        .map(|t| t.split(" · ").next().unwrap_or_default().to_string())
        .collect();
    assert_eq!(
        seen,
        vec!["Seen by pilot", "Seen by qa and pilot"],
        "one receipt per delivered reply, none under the undelivered one"
    );
}

/// rune-read-receipts spec 3/4 on the real payload: a reply the pilot's `deck_read` took on a scratch
/// deck draws its receipt from the deck's own view, not a hand-written `seen`.
#[test]
fn a_reply_the_pilot_read_draws_seen_by_from_the_deck() {
    let deck = support::Scratch::start();
    let id = support::question(&deck, "C:/work/alpha");
    let client = support::client_for(&deck);
    support::taken(
        client
            .act(&pilot_deck::act::Action::Reply {
                id: id.clone(),
                text: "Taken.".into(),
                choice: None,
                files: Vec::new(),
            })
            .expect("an answer"),
    );
    support::tool(
        &deck,
        "deck_read",
        serde_json::json!({ "repo": "C:/work/alpha", "author": "pilot" }),
    );
    let query = Query {
        screen: "thread".into(),
        id: Some(id),
        ..Query::default()
    };
    let s = State {
        view: client.view(&query).expect("the scratch deck's view"),
        ..State::default()
    };
    let mut rt = Runtime::new(s, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let seen: Vec<String> = rt
        .elements()
        .into_iter()
        .filter_map(|e| e.text)
        .filter(|t| t.starts_with("Seen by"))
        .collect();
    assert_eq!(seen.len(), 1, "one receipt: {seen:?}");
    assert!(
        ["now", "1 min ago"]
            .iter()
            .any(|age| seen[0] == format!("Seen by pilot · {age}")),
        "the deck's delivery worded: {seen:?}"
    );
}

/// rune-read-receipts spec 11/12 (QA-F2): a reply typed over two lines draws on two lines, as it
/// was posted; an agent's message now does too (deck-shows-every-ask S1).
#[test]
fn a_user_reply_draws_its_line_breaks() {
    let thread = serde_json::json!({
        "title": "Which port?",
        "kindLine": { "accent": "plain", "state": "pilot", "tone": "pilot", "kind": "question",
            "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
        "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
        "body": "Fixture.",
        "messages": [
            { "by": "you", "at": "2026-11-21T11:23:00Z", "text": "line1\nline2" },
            { "by": "pilot", "at": "2026-11-21T11:24:00Z", "text": "wrapped\nprose" }
        ]
    });
    let mut view = View::default();
    view.regions.insert("thread".into(), thread);
    let s = State {
        view,
        ..State::default()
    };
    let mut rt = Runtime::new(s, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let drawn: Vec<String> = rt.elements().into_iter().filter_map(|e| e.text).collect();
    assert!(
        drawn.iter().any(|t| t == "line1\nline2"),
        "the user's two lines: {drawn:?}"
    );
    assert!(
        drawn.iter().any(|t| t == "wrapped\nprose"),
        "the agent's typed break (deck-shows-every-ask S1): {drawn:?}"
    );
}

/// An ISO stamp `secs_before` seconds before the epoch second `base`, worked from the civil
/// calendar (Hinnant's `civil_from_days`), not from the code under test.
pub(crate) fn iso_at(base: u64, secs_before: u64) -> String {
    let t = base - secs_before;
    let (days, rem) = ((t / 86_400) as i64, t % 86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.000Z",
        rem / 3_600,
        rem % 3_600 / 60,
        rem % 60
    )
}

/// rune-read-receipts S6 (spec 6): the formatter's table.
#[test]
fn since_reads_the_age_as_a_value_alone() {
    use std::time::{Duration, UNIX_EPOCH};
    // 2026-11-21T12:00:00Z
    let now = UNIX_EPOCH + Duration::from_secs(1_795_262_400);
    let since = |iso: Option<&str>| regions::queue::since(iso, now);
    assert_eq!(since(Some("2026-11-21T11:56:00.000Z")), "4m");
    assert_eq!(since(Some("2026-11-21T09:55:00Z")), "2h5m");
    assert_eq!(since(Some("2026-11-18T08:00:00.000Z")), "3d4h");
    assert_eq!(since(Some("2026-11-21T11:59:30Z")), "0m", "under a minute");
    assert_eq!(
        since(Some("2026-11-21T12:30:00Z")),
        "0m",
        "a stamp in the future"
    );
    assert_eq!(
        since(Some("2026-11-21T11:01:00Z")),
        "59m",
        "last minute form"
    );
    assert_eq!(
        since(Some("2026-11-21T11:00:00Z")),
        "1h0m",
        "first hour form"
    );
    assert_eq!(since(Some("2026-11-20T12:01:00Z")), "23h59m");
    assert_eq!(
        since(Some("2026-11-20T12:00:00Z")),
        "1d0h",
        "first day form"
    );
    assert_eq!(since(None), "");
    assert_eq!(since(Some("12:00")), "", "not a stamp the deck writes");
    assert_eq!(since(Some("2026-13-45T25:00:00Z")), "", "out of range");
    // 2026-03-01T00:00:00Z: a February stamp, the branch the calendar math starts the year in March for.
    let march = UNIX_EPOCH + Duration::from_secs(1_772_323_200);
    assert_eq!(
        regions::queue::since(Some("2026-02-28T00:00:00Z"), march),
        "1d0h",
        "across the Feb/Mar edge"
    );
}

/// rune-read-receipts S6 (spec 6): a message, the kind line and the receipt read an age, none a clock.
#[test]
fn a_drawn_message_reads_an_age() {
    use std::time::{SystemTime, UNIX_EPOCH};
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("after the epoch")
        .as_secs();
    let thread = serde_json::json!({
        "title": "Which port?",
        "kindLine": { "accent": "plain", "state": "pilot", "tone": "pilot", "kind": "question",
            "at": iso_at(now, 3_600), "owner": "pilot" },
        "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
        "body": "Fixture.",
        "messages": [
            { "by": "you", "at": iso_at(now, 240), "text": "Taken.",
              "seen": { "by": ["pilot"], "at": iso_at(now, 120) } }
        ]
    });
    let mut view = View::default();
    view.regions.insert("thread".into(), thread);
    let s = State {
        view,
        ..State::default()
    };
    let mut rt = Runtime::new(s, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let texts: Vec<String> = rt.elements().into_iter().filter_map(|e| e.text).collect();
    let has = |want: &str| texts.iter().any(|t| t == want);
    assert!(has("you · 4 mins ago"), "{texts:?}");
    assert!(has("Seen by pilot · 2 mins ago"), "{texts:?}");
    assert!(has("1 HR AGO"), "{texts:?}");
    let clock = |t: &str| {
        let b = t.as_bytes();
        b.len() == 5 && b[2] == b':' && [0, 1, 3, 4].iter().all(|&i| b[i].is_ascii_digit())
    };
    assert_eq!(texts.iter().filter(|t| clock(t)).count(), 0, "{texts:?}");
}

/// rune-web-parity spec 5, 7: every field the view adds is drawn, its links as links, and an older deck's thread,
/// which sends none of them, still reads (E7).
#[test]
fn a_gate_draws_its_evidence_and_what_it_waits_on() {
    let mut thread = serde_json::json!({
        "title": "Gate 2",
        "kindLine": { "accent": "green", "state": "posted", "tone": "waiting", "kind": "GATE 2 · blocking",
            "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
        "nav": {},
        "body": "Straight answer.",
        "messages": [{ "by": "you", "at": "2026-11-21T11:23:00Z", "text": "Handoff failed" }],
    });
    let bare = support::texts_of(thread.clone());
    for words in ["Straight answer.", "BLOCKING"] {
        assert!(bare.iter().any(|t| t == words), "{bare:?}");
    }

    let added = serde_json::json!({
        "author": "qa",
        "chainNote": "Typing `/clear` starts this run.",
        "teaches": "itm_0000000000cc",
        "evidence": [
            { "label": "SHA", "text": "`5d6e7f8`" },
            { "label": "Ticket", "text": "Rune [matches] *it*", "link": "/thread/itm_0000000000aa" },
        ],
        "waitsOn": [{ "id": "itm_0000000000bb", "title": "Which_face?", "standing": "(default: A)" }],
        "skipped": [{ "id": "itm_0000000000dd", "command": "npm run live" }],
        "resolution": "Done.",
        "closedAt": "2026-11-21T11:30:00Z",
        "archived": true,
    });
    for (key, value) in added.as_object().expect("an object") {
        thread[key] = value.clone();
    }
    thread["messages"][0]["pickedUpAt"] = "2026-11-21T11:22:00Z".into();
    let all = support::plain(&support::texts_of(thread).join("\n"));
    for words in [
        "ARCHIVED",
        "qa",
        "Typing /clear starts this run.",
        "Teaches itm_0000000000cc",
        "SHA",
        "5d6e7f8",
        "TICKET",
        "Rune [matches] *it*",
        "Waits on: Which_face? (default: A)",
        "Skipped: npm run live (itm_0000000000dd)",
        "by the pilot; nothing failed.",
        "closed · ",
        "Done.",
    ] {
        assert!(all.contains(words), "{words:?} is drawn: {all}");
        assert!(
            !bare.iter().any(|t| t.contains(words)),
            "{words:?} is drawn unsent: {bare:?}"
        );
    }
}
