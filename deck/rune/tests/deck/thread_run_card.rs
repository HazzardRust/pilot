//! run-from-deck S5: a Run card in the window app. Its press posts the fingerprint the view sent, and a card
//! from a newer deck still draws.

use crate::support::{self, client_on, thread_only};

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Arc;

use pilot_deck::act::{Action, Form};
use pilot_deck::app::State;
use pilot_deck::client::{Query, View};
use rune::{ElementInfo, Env, Runtime};
use serde_json::{Value, json};

const ID: &str = "itm_0000000000a1";

/// A thread holding `run`, drawn as the window draws it.
fn drawn(run: Value) -> Runtime<State> {
    drawn_with(run, json!([]))
}

fn drawn_with(run: Value, messages: Value) -> Runtime<State> {
    let mut view = View::default();
    view.regions.insert(
        "thread".into(),
        json!({
            "title": "Install the hooks",
            "kindLine": { "accent": "blue", "state": "waiting", "tone": "waiting", "kind": "question", "at": "", "owner": "pilot" },
            "nav": {},
            "body": "Installs the hooks for you.\n\n```\nnpm ci\n```",
            "run": run,
            "messages": messages,
        }),
    );
    let state = State {
        view,
        query: Query {
            screen: "thread".into(),
            id: Some(ID.into()),
            ..Query::default()
        },
        ..State::default()
    };
    let mut rt = Runtime::new(state, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

fn keyed(rt: &Runtime<State>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements().into_iter().filter_map(|e| e.text).collect()
}

fn press(rt: &mut Runtime<State>, key: &str) {
    let at = keyed(rt, key).unwrap_or_else(|| panic!("no {key}")).rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

/// The first post `listener` takes, whole, answered as a deck that refuses it. The window's speed probe, a GET
/// sent beside every press, may come before it.
fn refused_post(listener: &TcpListener, reason: &str) -> String {
    let (mut stream, _) = listener.accept().expect("a post");
    let (mut request, mut chunk) = (String::new(), [0u8; 4096]);
    loop {
        let read = stream.read(&mut chunk).expect("the request");
        assert!(read > 0, "cut short: {request}");
        request.push_str(&String::from_utf8_lossy(&chunk[..read]));
        let Some((head, body)) = request.split_once("\r\n\r\n") else {
            continue;
        };
        let length = head
            .lines()
            .find_map(|line| {
                line.to_lowercase()
                    .strip_prefix("content-length:")?
                    .trim()
                    .parse()
                    .ok()
            })
            .unwrap_or(0);
        if body.len() >= length {
            break;
        }
    }
    let answer = format!(
        "HTTP/1.1 409 Conflict\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reason}",
        reason.len()
    );
    stream.write_all(answer.as_bytes()).expect("an answer");
    if request.starts_with("POST ") {
        return request;
    }
    refused_post(listener, reason)
}

#[test]
fn the_press_carries_what_was_drawn() {
    let stop = Action::StopRun { id: ID.into() };
    assert_eq!(stop.route(), "/run/stop");
    assert_eq!(stop.fields(), [("id", ID.to_string())]);

    let deck = support::Scratch::start();
    let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
    let port = listener.local_addr().expect("its address").port();
    let mut rt = drawn(json!({
        "command": "npm ci", "print": "0a1b-as-sent", "canRun": true, "canStop": false, "state": "waiting",
    }));
    let client = Arc::new(client_on(&deck, port));
    rt.update(move |s, _| s.pending.deck = Some(client));
    press(&mut rt, "run-press");

    let request = refused_post(&listener, "This card changed since it was drawn.");
    assert!(request.starts_with("POST /run HTTP/1.1\r\n"), "{request}");
    assert!(
        request.ends_with(&format!("\r\n\r\nid={ID}&print=0a1b-as-sent")),
        "{request}"
    );

    // The deck's own words for a refused press, not the bare status.
    let start = std::time::Instant::now();
    let mut answered = Vec::new();
    while answered.is_empty() && start.elapsed() < std::time::Duration::from_secs(5) {
        rt.update(|s, _| answered = s.pending.settle());
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let (key, acted) = answered.first().expect("an answer");
    assert_eq!(pilot_deck::regions::thread::pressed_on(key), Some(ID));
    assert_eq!(
        pilot_deck::act::refusal(acted).as_deref(),
        Some("This card changed since it was drawn.")
    );
}

#[test]
fn an_unknown_state_still_draws() {
    // A newer deck's: a state, notes and a field this Rune has never heard of, and a Run it offers.
    let rt = drawn(json!({
        "command": "npm ci", "print": "0a1b", "canRun": true, "state": "queued", "lane": { "n": 2 },
        "notes": ["Queued behind another command.", "It starts by itself."],
    }));
    let said = texts(&rt);
    for words in [
        "npm ci",
        "Queued behind another command.",
        "It starts by itself.",
    ] {
        assert!(said.iter().any(|t| t == words), "{words:?} in {said:?}");
    }
    assert!(keyed(&rt, "run-press").is_none(), "no Run");

    // The least a card can hold, and one this Rune cannot read: the thread draws either way.
    let least = drawn(json!({ "command": "npm ci" }));
    assert!(keyed(&least, "run-command").is_some());
    assert!(keyed(&least, "run-press").is_none() && keyed(&least, "run-stop").is_none());
    for unread in [Value::Null, json!({ "command": 7 }), json!("npm ci")] {
        let rt = drawn(unread);
        assert!(keyed(&rt, "run-card").is_none());
        assert!(texts(&rt).iter().any(|t| t == "Install the hooks"));
        assert_eq!(times(&rt, "npm ci"), 1, "the body whole, command and all");
    }
}

fn times(rt: &Runtime<State>, words: &str) -> usize {
    texts(rt).iter().filter(|t| t.contains(words)).count()
}

/// The body repeats the command for a Rune with no card: beside a card only its first line, the reason, is drawn.
#[test]
fn the_command_is_drawn_once() {
    let rt = drawn(json!({ "command": "npm ci" }));
    assert_eq!(times(&rt, "npm ci"), 1);
    assert_eq!(times(&rt, "Installs the hooks for you."), 1);
}

/// The message on how a run ended carries its output for the agent: the card draws it, once. The words are a
/// scratch deck's own.
#[test]
fn the_output_is_drawn_once() {
    let ended =
        "**command ended**\n\nFinished 2027-01-01 11:34, exit code 0.\n\n```\nhello from rune\n```";
    let messages = json!([
        { "by": "deck", "text": ended },
        { "by": "you", "text": "It said:\n\n```\nhello from rune\n```" },
    ]);
    // A Stop no one could confirm keeps what the command had printed, too.
    for state in ["finished", "unconfirmed"] {
        let run = json!({ "command": "echo", "state": state, "output": "hello from rune" });
        let rt = drawn_with(run, messages.clone());
        assert!(keyed(&rt, "run-output").is_some(), "{state}");
        assert_eq!(times(&rt, "exit code 0."), 1, "{state}");
        assert_eq!(
            times(&rt, "hello from rune"),
            2,
            "{state}: the card's and the user's own"
        );
    }
    // A card with no output leaves the message whole.
    let bare = drawn_with(json!({ "command": "echo", "state": "finished" }), messages);
    assert_eq!(times(&bare, "hello from rune"), 2);
}
