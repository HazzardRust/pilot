//! links-open S2: an address in a message is pressed as a link. This deck's own thread address opens in
//! the window; every other goes to the browser, read here as the request the headless runtime keeps.

use crate::queue::with_deck;
use crate::support;

use pilot_deck::app::State;
use pilot_deck::theme;
use rune::{Env, Runtime};
use support::Scratch;

/// A well-formed item id; the window opens its thread whether or not the deck still holds it.
const ID: &str = "itm_0123456789ab";

/// The message under test and nothing else, read from the view's `message`.
fn message_only(s: &State, _: &mut rune::Cx<State>) -> rune::El {
    let source = s.view.regions["message"].as_str().unwrap_or_default();
    rune::col()
        .w_full()
        .child(theme::markdown_as_typed(source, true))
}

/// A window drawing `source` with no deck of its own set, as the real window has none (L4).
fn message(source: &str) -> Runtime<State> {
    let mut state = State::default();
    state
        .view
        .regions
        .insert("message".into(), serde_json::json!(source));
    let mut rt = Runtime::new(state, message_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.state.pending.deck.is_none(), "no deck set by the test");
    rt
}

/// The middle of every link drawn, in order.
fn links(rt: &Runtime<State>) -> Vec<(f32, f32)> {
    rt.elements()
        .into_iter()
        .filter(|e| e.role == "link")
        .map(|e| (e.rect[0] + e.rect[2] / 2.0, e.rect[1] + e.rect[3] / 2.0))
        .collect()
}

/// Presses every link of `source` in turn: the browser requests made, and the thread the window shows.
fn pressed(source: &str) -> (Vec<String>, Option<String>) {
    let mut rt = message(source);
    for (x, y) in links(&rt) {
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(0.0);
    }
    let shown = (rt.state.query.screen == "thread")
        .then(|| rt.state.query.id.clone())
        .flatten();
    (rt.take_url_requests(), shown)
}

#[test]
fn a_plain_address_in_a_message_can_be_pressed() {
    for (source, asked) in [
        ("Open it: http://a.test/b", vec!["http://a.test/b"]),
        (
            "Please open it and press **Reopen**: http://a.test/b",
            vec!["http://a.test/b"],
        ),
        (
            "**Reopen** https://a.test/b then wait",
            vec!["https://a.test/b"],
        ),
        ("Open www.a.test now", vec!["http://www.a.test"]),
        (
            "http://a.test/1 and http://b.test/2",
            vec!["http://a.test/1", "http://b.test/2"],
        ),
    ] {
        let (requests, shown) = pressed(source);
        let requests: Vec<&str> = requests.iter().map(|u| u.trim_end_matches('/')).collect();
        assert_eq!(requests, asked, "{source}");
        assert_eq!(shown, None, "{source}");
    }
}

#[test]
fn this_decks_address_opens_in_the_window() {
    let deck = Scratch::start();
    let own = format!("{}/thread/{ID}", deck.url);

    for source in [
        format!("Please open it and press **Reopen**: {own}"),
        format!("[the thread]({own})"),
    ] {
        let (requests, shown) = with_deck(&deck, || pressed(&source));
        assert_eq!(requests, Vec::<String>::new(), "no browser: {source}");
        assert_eq!(shown.as_deref(), Some(ID), "the thread is shown: {source}");
    }
}

#[test]
fn any_other_decks_address_goes_to_the_browser() {
    let deck = Scratch::start();
    let port = deck.port;
    let other = if port == 65535 { port - 1 } else { port + 1 };
    // A port one digit longer than this deck's, which opens with it: read as text, never dialled.
    let longer = format!("{port}0");

    for address in [
        format!("http://127.0.0.1:{other}/thread/{ID}"),
        format!("http://localhost:{port}/thread/{ID}"),
        format!("http://a.test:{port}/thread/{ID}"),
        format!("http://127.0.0.1:{port}/thread/itm_0123"),
        format!("http://127.0.0.1:{port}/archive"),
    ] {
        let (requests, shown) = with_deck(&deck, || pressed(&format!("Open {address} now")));
        assert_eq!(requests, vec![address.clone()], "{address}");
        assert_eq!(shown, None, "{address}");
    }
    let (_, shown) = with_deck(&deck, || {
        pressed(&format!("Open http://127.0.0.1:{longer}/thread/{ID} now"))
    });
    assert_eq!(shown, None, "a longer port is not this deck's");
}

#[test]
fn an_address_in_code_stays_text() {
    for source in [
        "Run `curl http://a.test/code` then http://a.test/b",
        "Then http://a.test/b\n\n```\ncurl http://a.test/code\n```\n",
    ] {
        let (requests, _) = pressed(source);
        assert_eq!(requests, vec!["http://a.test/b"], "{source}");
    }
}
