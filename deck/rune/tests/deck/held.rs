//! rune-memory S1: a held screen draws on the press, before the deck answers. `window` has no fetcher, so
//! nothing it draws after a press can be an answer to that press.

use crate::support;

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::{Arc, mpsc};
use std::time::{Duration, Instant};

use pilot_deck::app::{self, State};
use pilot_deck::client::{Client, Query};
use pilot_deck::held::Held;
use pilot_deck::live::{self, Feed, Inbox};
use rune::{Env, Runtime, TextEdit};
use serde_json::json;
use support::{Scratch, client_for, client_on, frame_until, id_in, live_window, tool};

const ALPHA: &str = "C:/work/alpha";
const BETA: &str = "C:/work/beta";

fn thread(id: &str) -> Query {
    Query {
        screen: "thread".into(),
        id: Some(id.into()),
        ..Query::default()
    }
}

fn home(repo: &str) -> Query {
    Query {
        run: Some(repo.into()),
        ..Query::default()
    }
}

/// An open question on `repo` with a title of its own.
fn ask(deck: &Scratch, title: &str, repo: &str) -> String {
    let args =
        json!({ "kind": "question", "title": title, "body": "A or B", "repo": repo, "author": "" });
    id_in(&tool(deck, "deck_post", args))
}

fn say(deck: &Scratch, id: &str, text: &str) {
    let args = json!({ "id": id, "text": text, "author": "" });
    tool(deck, "deck_reply", args);
}

/// One whole load, as the fetcher lands it.
fn load(client: &Client, held: &mut Held) {
    let mut from = Some(0);
    while let Some(at) = from {
        let part = client.threads("", at).expect("a part");
        from = part.next;
        held.land(part);
    }
}

/// The window on `query` with every open thread held.
fn window(deck: &Scratch, query: Query) -> Runtime<State> {
    let client = client_for(deck);
    let inbox = Inbox::default();
    load(&client, &mut inbox.held());
    let mut state = State {
        view: client.view(&query).expect("the view"),
        query,
        live: Some(inbox),
        ..State::default()
    };
    state.pending.deck = Some(Arc::new(client));
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    rt
}

fn go(rt: &mut Runtime<State>, query: Query) {
    rt.update(|s, _| app::go(s, query));
    rt.frame(1.0 / 60.0);
}

fn shows(rt: &Runtime<State>, words: &str) -> bool {
    rt.elements()
        .iter()
        .any(|e| !e.exiting && e.text.as_deref().is_some_and(|t| t.contains(words)))
}

fn press(rt: &mut Runtime<State>, key: &str) {
    rt.frame(1.0);
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} drawn"));
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

/// Polls the window until the deck has answered every post.
fn answered(rt: &mut Runtime<State>, key: &str) {
    assert!(rt.state.pending.is_sent(key), "{key} is out");
    let start = std::time::Instant::now();
    while rt.state.pending.is_sent(key) {
        assert!(start.elapsed().as_secs() < 5, "{key} was not answered");
        std::thread::sleep(Duration::from_millis(5));
        rt.update(|s, tx| {
            app::poll(s, 0.0, tx);
        });
    }
    rt.frame(1.0);
}

#[test]
fn a_held_thread_draws_with_no_answer() {
    let deck = Scratch::start();
    let (one, two) = (ask(&deck, "One?", ALPHA), ask(&deck, "Two?", ALPHA));
    say(&deck, &two, "said on two");
    let mut rt = window(&deck, thread(&two));
    rt.update(|s, _| s.regions.reply.draft = TextEdit::new("for two"));
    go(&mut rt, thread(&one));
    rt.update(|s, _| s.regions.reply.draft = TextEdit::new("for one"));
    let late = ask(&deck, "Late?", ALPHA);
    drop(deck);

    go(&mut rt, thread(&two));

    assert!(shows(&rt, "Two?") && shows(&rt, "said on two"));
    assert_eq!(rt.state.regions.reply.draft.text, "for two");
    assert_eq!(rt.state.view.regions["reply"]["id"], two.as_str());

    // One posted since the load asks as before: no box until its own answer (E1).
    go(&mut rt, thread(&late));
    assert!(!shows(&rt, "Late?"));
    assert!(!rt.state.view.regions.contains_key("reply"));
}

#[test]
fn a_reply_sent_just_before_leaving_is_there_on_return() {
    let deck = Scratch::start();
    let (one, two) = (ask(&deck, "One?", ALPHA), ask(&deck, "Two?", ALPHA));
    let mut rt = window(&deck, thread(&one));
    // A part built before the reply lands after it.
    let older = client_for(&deck).threads("", 0).expect("a part");
    rt.update(|s, _| s.regions.reply.draft = TextEdit::new("port 4400"));
    press(&mut rt, "send");
    answered(&mut rt, "reply-press");

    go(&mut rt, thread(&two));
    assert!(!shows(&rt, "port 4400"));
    rt.state.live.as_ref().expect("live").held().land(older);
    go(&mut rt, thread(&one));

    assert!(shows(&rt, "port 4400"));
}

#[test]
fn a_load_brings_newer_words_and_drops_a_closed_thread() {
    let deck = Scratch::start();
    let (one, two) = (ask(&deck, "One?", ALPHA), ask(&deck, "Two?", ALPHA));
    let mut rt = window(&deck, thread(&one));
    say(&deck, &one, "the newer words");
    let args = json!({ "id": two, "resolution": "done", "author": "" });
    tool(&deck, "deck_resolve", args);
    let mut held = rt.state.live.as_ref().expect("an inbox").held();
    assert!(held.holds(&two));
    load(&client_for(&deck), &mut held);
    assert!(!held.holds(&two));
    drop(held);
    assert!(!shows(&rt, "the newer words"), "the open view is older");

    // Leaving the older view does not put it over the newer part.
    go(&mut rt, thread(&two));
    go(&mut rt, thread(&one));

    assert!(shows(&rt, "the newer words"));
}

#[test]
fn done_on_a_thread_closed_elsewhere_says_why() {
    let deck = Scratch::start();
    let steps = support::seed_steps(&deck, ALPHA, 2);
    let other = ask(&deck, "Other?", ALPHA);
    let mut rt = window(&deck, thread(&other));
    let client = client_for(&deck);
    let close = pilot_deck::act::Action::Close { id: steps.clone() };
    support::taken(client.act(&close).expect("an answer"));
    let (key, why) = (format!("done-{steps}"), format!("item {steps} is closed"));

    // Refused after the user has moved on: nothing on the thread now open.
    go(&mut rt, thread(&steps));
    press(&mut rt, "steps-done");
    go(&mut rt, thread(&other));
    answered(&mut rt, &key);
    assert!(!shows(&rt, &why), "another thread's refusal");

    go(&mut rt, thread(&steps));
    press(&mut rt, "steps-done");
    answered(&mut rt, &key);
    assert!(shows(&rt, &why), "the refusal");

    // The fresh answer draws it closed, and the reason stays (E3).
    rt.update(|s, _| s.view = client.view(&s.query).expect("the fresh view"));
    rt.frame(1.0);
    assert!(rt.find("steps-done").is_none(), "drawn as closed");
    assert!(shows(&rt, &why), "the refusal under the closed thread");
    go(&mut rt, thread(&other));
    assert!(!shows(&rt, &why), "carried to another thread");
}

#[test]
fn a_held_thread_draws_under_the_banner_once_the_deck_stops() {
    let deck = Scratch::start();
    let one = ask(&deck, "One?", ALPHA);
    let mut rt = live_window(&deck);
    frame_until(&mut rt, "the load", |rt| {
        rt.state.live.as_ref().expect("live").held().holds(&one)
    });
    drop(deck);

    go(&mut rt, thread(&one));
    assert!(shows(&rt, "One?"));
    frame_until(&mut rt, "the banner", |rt| shows(rt, "deck not running"));
    assert!(shows(&rt, "One?"));
}

#[test]
fn an_older_decks_404_leaves_a_press_as_it_was() {
    let deck = Scratch::start();
    let listener = TcpListener::bind("127.0.0.1:0").expect("a port");
    let port = listener.local_addr().expect("its address").port();
    let (asked, asks) = mpsc::channel();
    // A deck with no `screen=threads`, whose stream keeps saying `changed`.
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let mut head = BufReader::new(&stream).lines().map_while(Result::ok);
            let line = head.next().unwrap_or_default();
            head.take_while(|line| !line.is_empty()).for_each(drop);
            if line.contains("/events") {
                let _ = stream.write_all(b"HTTP/1.1 200 OK\r\n\r\n");
                std::thread::spawn(move || {
                    while stream.write_all(b"event: changed\n\n").is_ok() {
                        std::thread::sleep(Duration::from_millis(500));
                    }
                });
                continue;
            }
            let (status, body) = if line.contains("screen=threads") {
                let _ = asked.send(());
                ("404 Not Found", "")
            } else {
                ("200 OK", r#"{"screen":"thread","seq":7,"regions":{}}"#)
            };
            let head = format!("HTTP/1.1 {status}\r\nContent-Length: {}", body.len());
            let _ = write!(stream, "{head}\r\nConnection: close\r\n\r\n{body}");
        }
    });
    let inbox = live::start(client_on(&deck, port), Query::default(), Arc::new(|| {}));
    asks.recv_timeout(Duration::from_secs(5)).expect("one ask");

    inbox.ask(&thread("itm_a"));

    // The deck changing all the while, the load is asked for again only past the rest between two.
    let again = Instant::now();
    asks.recv_timeout(Duration::from_secs(5))
        .expect("a second ask");
    assert!(again.elapsed() > Duration::from_millis(1500));
    assert!(matches!(inbox.take(), Some(Feed::View(view)) if view.seq == 7));
}

#[test]
fn a_home_left_is_there_on_return() {
    let deck = Scratch::start();
    let one = ask(&deck, "One?", ALPHA);
    ask(&deck, "Far?", BETA);
    let client = client_for(&deck);
    let mut rt = window(&deck, home(ALPHA));
    for repo in [ALPHA, BETA] {
        let view = client.view(&home(repo)).expect("a home");
        let inbox = rt.state.live.as_ref().expect("an inbox");
        inbox.held().keep(&home(repo), &view);
    }

    // The same deck: its list at once, the side panes as they are now.
    go(&mut rt, thread(&one));
    rt.state.view.regions.insert("usage".into(), json!("newer"));
    go(&mut rt, home(ALPHA));
    assert!(rt.find("thread-head").is_none() && shows(&rt, "One?"));
    assert_eq!(rt.state.view.regions["usage"], "newer");

    // Another deck: whole, side panes and all.
    go(&mut rt, home(BETA));
    assert!(shows(&rt, "Far?") && !shows(&rt, "One?"));
    assert_ne!(rt.state.view.regions["usage"], "newer");
}
