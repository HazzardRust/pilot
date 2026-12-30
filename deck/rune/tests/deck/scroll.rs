//! rune-panes S1, rune-web-parity S3: the centre column scrolls between its header and a thread's reply box,
//! which never leaves the window. A thread opens at its top or where it was left and the wheel, the page keys and Home and End reach both of its ends; a key the reply box holds
//! never scrolls it; home opens at the top; a live refetch leaves a reader scrolled up in place.
//! Every view here is a real scratch deck's, seeded through its own tools.

use crate::support::{Scratch, client_for, id_in, secret, tool};

use pilot_deck::app::{self, State};
use pilot_deck::client::{Client, Query, View};
use rune::{Env, Key, KeyEvent, Mods, Runtime, TextEdit};
use serde_json::json;
use std::sync::Arc;

const REPO: &str = "C:/work/alpha";
const HEIGHT: f32 = 900.0;
const MESSAGES: usize = 60;

/// A question with `MESSAGES` replies from an agent, numbered from 1, on a registered deck.
fn long_thread() -> (Scratch, String) {
    let deck = Scratch::start();
    register(&deck);
    let id = id_in(&tool(
        &deck,
        "deck_post",
        json!({ "kind": "question", "title": "Which port?", "body": "A or B", "repo": REPO, "author": "" }),
    ));
    for n in 1..=MESSAGES {
        say(&deck, &id, n);
    }
    (deck, id)
}

fn register(deck: &Scratch) {
    ureq::post(format!("{}/api/runs", deck.url))
        .header("Authorization", format!("Bearer {}", secret(deck)))
        .send_json(json!({ "repo": REPO, "pid": deck.pid }))
        .expect("a run registers");
}

fn say(deck: &Scratch, id: &str, n: usize) {
    tool(
        deck,
        "deck_reply",
        json!({ "id": id, "text": format!("Message number {n}") }),
    );
}

fn thread_query(id: &str) -> Query {
    Query {
        screen: "thread".into(),
        id: Some(id.into()),
        ..Query::default()
    }
}

fn view_of(client: &Client, query: &Query) -> View {
    client.view(query).expect("the scratch deck's view")
}

/// The whole window on `query`, 900 px tall, with the window's own key route.
fn window(deck: &Scratch, query: &Query) -> Runtime<State> {
    let client = client_for(deck);
    let mut state = State {
        view: view_of(&client, query),
        query: query.clone(),
        ..State::default()
    };
    state.pending.deck = Some(Arc::new(client));
    let mut rt = Runtime::new(state, app::view, (1280.0, HEIGHT), Env::new(true, 1.0));
    rt.on_key = app::spec().on_key;
    rt.frame(0.0);
    rt
}

fn settle(rt: &mut Runtime<State>) {
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
}

/// The drawn rect of the element in the centre column whose text is `words`; a side pane may
/// say the same words.
fn rect_with(rt: &Runtime<State>, words: &str) -> [f32; 4] {
    let ([left, _, width, _], _) = rt.presented("centre").expect("the centre is drawn");
    rt.elements()
        .into_iter()
        .filter(|e| e.rect[0] >= left && e.rect[0] < left + width)
        .find(|e| e.text.as_deref().map(str::trim) == Some(words))
        .map(|e| e.rect)
        .unwrap_or_else(|| panic!("{words:?} is drawn"))
}

fn focused(rt: &Runtime<State>) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|e| e.focused)
        .and_then(|e| e.key)
}

/// Whether `r` shows between the fixed header and the reply box, or the window's bottom edge with no box: an
/// element scrolled under either is not in view.
fn in_window(rt: &Runtime<State>, r: [f32; 4]) -> bool {
    let ([_, top, _, height], _) = rt.presented("header").expect("the header is drawn");
    let foot = rt.presented("reply").map_or(HEIGHT, |([_, y, ..], _)| y);
    r[1] >= top + height && r[1] + r[3] <= foot
}

/// Whether the element `key` is drawn whole inside the window.
fn whole(rt: &Runtime<State>, key: &str) -> bool {
    let all = rt.elements();
    let e = all.iter().find(|e| e.key.as_deref() == Some(key));
    let e = e.unwrap_or_else(|| panic!("no {key}"));
    e.visible == e.rect && e.rect[1] >= 0.0 && e.rect[1] + e.rect[3] <= HEIGHT
}

fn offset(rt: &Runtime<State>) -> f32 {
    rt.state.centre_y.get()
}

fn last(rt: &Runtime<State>) -> [f32; 4] {
    rect_with(rt, &format!("Message number {MESSAGES}"))
}

fn press(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    settle(rt);
}

fn wheel(rt: &mut Runtime<State>, dy: f32, times: usize) {
    for _ in 0..times {
        rt.wheel(640.0, HEIGHT / 2.0, dy);
        rt.frame(0.0);
    }
    settle(rt);
}

/// Spec 3: the box and its buttons are inside the window wherever the reader is.
#[test]
fn the_reply_box_stays_in_view() {
    let (deck, id) = long_thread();
    let mut rt = window(&deck, &thread_query(&id));
    let boxed = |rt: &Runtime<State>, at: &str| {
        for key in ["reply", "reply-text", "send", "close", "table"] {
            assert!(whole(rt, key), "{key} is out of the window at the {at}");
        }
    };
    boxed(&rt, "top");
    wheel(&mut rt, -1000.0, 1);
    assert!(
        offset(&rt) > 0.0 && !in_window(&rt, last(&rt)),
        "the middle"
    );
    boxed(&rt, "middle");
    press(&mut rt, Key::End);
    assert!(in_window(&rt, last(&rt)), "the end");
    boxed(&rt, "end");
}

/// E3: a long reply and a table scroll inside a box of at most half the window, its buttons in view.
#[test]
fn a_tall_reply_takes_at_most_half_the_window() {
    let (deck, id) = long_thread();
    let mut rt = window(&deck, &thread_query(&id));
    rt.update(|s, _| {
        s.regions.reply.draft = TextEdit::new("a line\n".repeat(30).as_str());
        s.regions.reply.insert_table();
    });
    settle(&mut rt);
    let ([_, _, _, height], _) = rt.presented("reply").expect("the box");
    assert!(height <= HEIGHT / 2.0, "the box is {height} tall");
    for key in ["reply", "send", "close", "table"] {
        assert!(whole(&rt, key), "{key} is out of view");
    }
}

/// Spec 3, E4, E5: a first visit starts at the top, a message arriving moves nothing, and a second visit is where
/// the first was left.
#[test]
fn a_thread_opens_at_its_top_and_stays_put() {
    let (deck, id) = long_thread();
    let query = thread_query(&id);
    let mut rt = window(&deck, &query);
    assert_eq!(offset(&rt), 0.0, "a first visit");
    assert!(in_window(&rt, rect_with(&rt, "Which port?")), "its title");

    let arrives = |rt: &mut Runtime<State>, n: usize| {
        say(&deck, &id, n);
        let view = view_of(&client_for(&deck), &query);
        rt.update(|s, _| s.view = view);
        settle(rt);
    };
    arrives(&mut rt, MESSAGES + 1);
    assert_eq!(offset(&rt), 0.0, "a message arrives at the top");
    wheel(&mut rt, -1000.0, 1);
    let left = offset(&rt);
    assert!(left > 0.0, "scrolled");
    arrives(&mut rt, MESSAGES + 2);
    assert_eq!(offset(&rt), left, "a message arrives while reading");

    // Away and back: the thread's view lands some frames after the press.
    let home = Query::default();
    let away = view_of(&client_for(&deck), &home);
    rt.update(|s, _| {
        app::go(s, home);
        s.view = away;
    });
    settle(&mut rt);
    assert_eq!(offset(&rt), 0.0, "home is at its top");
    rt.update(|s, _| app::back(s));
    settle(&mut rt);
    let back = view_of(&client_for(&deck), &query);
    rt.update(|s, _| s.view = back);
    settle(&mut rt);
    assert_eq!(offset(&rt), left, "a second visit");
}

/// E5 on a closed thread, reached from another: the place waits for its own view, not the shorter thread's
/// still drawn.
#[test]
fn a_closed_thread_opened_from_a_shorter_one_is_where_it_was_left() {
    let (deck, id) = long_thread();
    tool(
        &deck,
        "deck_resolve",
        json!({ "id": id, "resolution": "A" }),
    );
    let short = thread_query(&deck_question(&deck));
    let long = thread_query(&id);
    let mut rt = window(&deck, &long);
    wheel(&mut rt, -1000.0, 1);
    let left = offset(&rt);
    assert!(left > 0.0, "scrolled");
    for query in [short, long] {
        let view = view_of(&client_for(&deck), &query);
        rt.update(|s, _| app::go(s, query));
        settle(&mut rt);
        rt.update(|s, _| s.view = view);
        settle(&mut rt);
    }
    assert_eq!(offset(&rt), left, "a second visit");
}

fn deck_question(deck: &Scratch) -> String {
    crate::support::question(deck, REPO)
}

#[test]
fn the_wheel_reaches_the_top_and_the_bottom() {
    let (deck, id) = long_thread();
    let mut rt = window(&deck, &thread_query(&id));
    wheel(&mut rt, 2000.0, 20);
    let title = rect_with(&rt, "Which port?");
    assert!(
        in_window(&rt, title),
        "the wheel up shows the title: {title:?}"
    );
    assert!(!in_window(&rt, last(&rt)), "and the last message has left");
    wheel(&mut rt, -2000.0, 20);
    let r = last(&rt);
    assert!(
        in_window(&rt, r),
        "the wheel down shows the last message: {r:?}"
    );
}

#[test]
fn keys_scroll_the_centre() {
    let (deck, id) = long_thread();
    let mut rt = window(&deck, &thread_query(&id));
    assert!(!rt.has_focus(), "a thread just opened holds no focus");
    press(&mut rt, Key::End);
    press(&mut rt, Key::PageUp);
    assert!(
        !in_window(&rt, last(&rt)),
        "PageUp moves the last message out"
    );
    press(&mut rt, Key::End);
    assert!(in_window(&rt, last(&rt)), "End brings it back");
    press(&mut rt, Key::Home);
    let title = rect_with(&rt, "Which port?");
    assert!(in_window(&rt, title), "Home shows the title: {title:?}");
    let before = last(&rt)[1];
    press(&mut rt, Key::Down);
    let moved = before - last(&rt)[1];
    assert!(
        (moved - 40.0).abs() <= 1.0,
        "Down moves the centre 40 px: {moved}"
    );
    press(&mut rt, Key::Up);
    assert!((last(&rt)[1] - before).abs() <= 1.0, "Up moves it back");
}

#[test]
fn the_head_stays_at_a_long_threads_end() {
    let (deck, id) = long_thread();
    let mut rt = window(&deck, &thread_query(&id));
    press(&mut rt, Key::End);
    assert!(in_window(&rt, last(&rt)), "at the thread's end");
    assert!(
        !in_window(&rt, rect_with(&rt, "Which port?")),
        "the title has scrolled away"
    );
    let ([x, y, w, h], _) = rt.presented("thread-head").expect("the head is drawn");
    assert!(
        y >= 0.0 && y + h <= HEIGHT && x >= 0.0 && w > 0.0,
        "the head lies inside the window: {:?}",
        [x, y, w, h]
    );
    let ([_, top, _, _], _) = rt
        .presented(&format!("{}-thread-{id}", app::CENTRE))
        .expect("the viewport");
    assert!(
        y + h <= top,
        "and above the viewport, taking no message's room"
    );
}

#[test]
fn a_key_in_the_reply_box_is_not_a_scroll() {
    let (deck, id) = long_thread();
    let mut rt = window(&deck, &thread_query(&id));
    let ([x, y, w, h], _) = rt.presented("reply-text").expect("the reply box is drawn");
    let (x, y) = (x + w / 2.0, y + h / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(
        focused(&rt).as_deref(),
        Some("reply-text"),
        "the box holds focus"
    );
    // Off both ends, so any of them would move the centre were it a scroll.
    wheel(&mut rt, -1000.0, 1);
    for key in [
        Key::Home,
        Key::End,
        Key::Up,
        Key::Down,
        Key::PageUp,
        Key::PageDown,
    ] {
        let before = last(&rt);
        press(&mut rt, key.clone());
        assert_eq!(
            last(&rt)[1],
            before[1],
            "{key:?} in the reply box moves 0 px"
        );
    }
}

#[test]
fn home_opens_at_the_top_and_the_wheel_reaches_the_last_card() {
    let deck = Scratch::start();
    register(&deck);
    for n in 1..=40 {
        deck.post(&format!("Card number {n}"), REPO);
    }
    let query = Query {
        run: Some(REPO.into()),
        ..Query::default()
    };
    let mut rt = window(&deck, &query);
    settle(&mut rt);
    // The cards' titles, top to bottom as drawn.
    let titles = |rt: &Runtime<State>| {
        let mut all: Vec<[f32; 4]> = (1..=40)
            .map(|n| rect_with(rt, &format!("Card number {n}")))
            .collect();
        all.sort_by(|a, b| a[1].total_cmp(&b[1]));
        all
    };
    let cards = titles(&rt);
    assert!(
        in_window(&rt, cards[0]),
        "the first card is in the window: {:?}",
        cards[0]
    );
    assert!(!in_window(&rt, cards[39]), "the last card is below it");
    wheel(&mut rt, -2000.0, 40);
    let r = titles(&rt)[39];
    assert!(in_window(&rt, r), "the wheel reaches the last card: {r:?}");
}
