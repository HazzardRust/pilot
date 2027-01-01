//! rune-place-and-chat S1: the Chat pane's message list in the side area, as its border is dragged. The
//! list takes the room a taller pane gives, keeps its 12 lines otherwise, stays at the newest
//! message, and scrolls in its own box.

use pilot_deck::app::{self, State};
use pilot_deck::client::View;
use pilot_deck::prefs::Prefs;
use pilot_deck::theme::size;
use rune::{Env, Runtime, WheelEvent};
use serde_json::{Value, json};

const FRAME: f64 = 1.0 / 60.0;
const LAST: &str = "chat-39";

/// The window with Chat at `height`, its contents' own when none, over a long Tickets pane.
fn window(height: Option<f32>) -> Runtime<State> {
    let repo = "C:/work/alpha";
    let messages: Vec<Value> = (0..40)
        .map(
            |n| json!({ "by": "pilot", "at": "2026-11-21T11:23:00Z", "text": format!("line {n}") }),
        )
        .collect();
    let rows: Vec<Value> = (0..60)
        .map(|n| json!({ "id": format!("itm_t{n}"), "name": format!("Ticket {n}"), "state": "queued", "canMove": { "up": false, "down": false } }))
        .collect();
    let regions = json!({
        "chat": { "id": "itm_chat", "messages": messages },
        "tickets": { "repo": repo, "groups": [{ "colour": "red", "label": "Red", "rows": rows }] },
    });
    let mut prefs = Prefs {
        open_panels: ["~", "chat", "tickets"].map(String::from).into(),
        ..Prefs::default()
    };
    let folds = prefs.folds.entry(repo.into()).or_default();
    folds.insert("red".into());
    if let Some(height) = height {
        prefs.pane_heights.insert("chat".into(), height);
    }
    let view = View {
        screen: "home".into(),
        seq: 1,
        regions: regions
            .as_object()
            .expect("an object of regions")
            .clone()
            .into(),
    };
    let mut state = State {
        view,
        prefs,
        ..State::default()
    };
    state.query.run = Some(repo.into());
    // Tall enough for Chat dragged 300 px past its contents over the room Tickets keeps.
    let mut rt = Runtime::new(state, app::view, (1280.0, 1200.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    rt
}

/// `key`'s top and height as the window shows it.
fn span(rt: &Runtime<State>, key: &str) -> (f32, f32) {
    let ([_, y, _, h], _) = rt
        .presented(key)
        .unwrap_or_else(|| panic!("no {key} drawn"));
    (y, h)
}

fn list(rt: &Runtime<State>) -> f32 {
    span(rt, "chat-messages").1
}

fn natural() -> f32 {
    span(&window(None), "panel-chat").1
}

/// `key` lies whole inside `within`, to the pixel.
fn inside(rt: &Runtime<State>, key: &str, within: &str) -> bool {
    let ((y, h), (top, tall)) = (span(rt, key), span(rt, within));
    y >= top - 1.0 && y + h <= top + tall + 1.0
}

/// How far `key` moves up for five wheel notches of `dy` over `over`.
fn wheeled(rt: &mut Runtime<State>, over: &str, dy: f32, key: &str) -> f32 {
    let before = span(rt, key).0;
    let (x, y) = rt.find(over).expect("what the wheel turns over");
    rt.pointer_move(x, y);
    for _ in 0..5 {
        rt.wheel_event(WheelEvent::new(0.0, dy).at(x, y).notch(true));
        for _ in 0..4 {
            rt.frame(FRAME);
        }
    }
    for _ in 0..60 {
        rt.frame(FRAME);
    }
    before - span(rt, key).0
}

#[test]
fn a_chat_pane_dragged_taller_gives_its_messages_the_room() {
    let undragged = list(&window(None));
    let rt = window(Some(natural() + 300.0));

    let grown = list(&rt) - undragged;
    assert!((grown - 300.0).abs() <= 1.0, "the list grew {grown}");
    let (top, tall) = span(&rt, "chat-messages");
    assert!(
        span(&rt, "chat-draft").0 >= top + tall,
        "the draft box is not under it"
    );
    assert!(inside(&rt, "chat-send", "panel-chat"), "Send left the pane");
}

#[test]
fn a_chat_pane_undragged_or_short_keeps_twelve_lines() {
    assert_eq!(list(&window(None)), 12.0 * size::row, "undragged");

    // Send is cut off and the draft box's middle, where the wheel turns, is not.
    let mut rt = window(Some(natural() - 60.0));
    assert_eq!(list(&rt), 12.0 * size::row, "shorter");
    assert!(
        !inside(&rt, "chat-send", "panel-chat-body"),
        "nothing to scroll to"
    );
    wheeled(&mut rt, "chat-draft", -100.0, "chat-send");
    assert!(
        inside(&rt, "chat-send", "panel-chat-body"),
        "the pane's body did not scroll to Send"
    );
}

/// The border between Chat and Tickets, dragged down and back with the button still held.
#[test]
fn the_messages_stay_at_the_newest_while_the_pane_is_dragged() {
    let mut rt = window(None);
    assert!(inside(&rt, LAST, "chat-messages"), "opens at the newest");
    let at_first = list(&rt);

    let (x, y) = rt.find("panel-tickets-border").expect("the border");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    for step in (1..=10).chain((0..10).rev()) {
        let by = 20.0 * step as f32;
        rt.pointer_move(x, y + by);
        rt.frame(FRAME);
        let grown = list(&rt) - at_first;
        assert!((grown - by).abs() <= 1.0, "dragged {by}, it grew {grown}");
        assert!(
            inside(&rt, LAST, "chat-messages"),
            "dragged {by}, the newest message left the view"
        );
    }
}

/// Chat at its contents' height or taller: its body has nothing to scroll, and the wheel still turns the
/// messages, whatever fraction a drag saved.
#[test]
fn a_wheel_over_a_tall_chat_scrolls_its_messages() {
    for taller in [0.0, 91.37, 300.003] {
        let mut rt = window(Some(natural() + taller));
        let moved = wheeled(&mut rt, "chat-messages", 100.0, LAST);
        assert!(moved < -100.0, "{taller} taller, it moved {moved}");
    }
}
