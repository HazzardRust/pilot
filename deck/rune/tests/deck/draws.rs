//! rune-memory S2: the side panes draw only what shows and are built again only when what they show
//! changed, and a press, a drag, a scroll and a selection in one work as they did when every frame
//! built it whole.

use pilot_deck::app::{self, State};
use pilot_deck::client::View;
use pilot_deck::prefs::Prefs;
use rune::{Env, Runtime};
use serde_json::{Value, json};

const FRAME: f64 = 1.0 / 60.0;

fn view_of(regions: Value) -> View {
    serde_json::from_value(json!({ "screen": "home", "seq": 1, "regions": regions }))
        .expect("a view")
}

/// The app's window at `height`, showing `regions` in the panes `open`.
fn window(regions: Value, open: &[&str], height: f32) -> Runtime<State> {
    let state = State {
        view: view_of(regions),
        prefs: Prefs {
            open_panels: ["~"].iter().chain(open).map(|p| p.to_string()).collect(),
            ..Prefs::default()
        },
        ..State::default()
    };
    let mut rt = Runtime::new(state, app::view, (1280.0, height), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    rt
}

fn chat(n: usize) -> Value {
    let said =
        |i| json!({ "by": "pilot", "at": "2026-11-21T11:23:00Z", "text": format!("line {i}") });
    json!({ "chat": { "id": "itm_chat", "messages": (0..n).map(said).collect::<Vec<Value>>() } })
}

fn notices(ids: &[String]) -> Value {
    let one = |id: &String| json!({ "id": id, "title": format!("Notice {id}") });
    json!({ "notifications": { "notices": ids.iter().map(one).collect::<Vec<_>>(), "open": [] } })
}

/// A long list builds no more than one ten times shorter, itself longer than what is built.
#[test]
fn a_long_list_builds_no_more_than_a_short_one() {
    let ids = |n| (0..n).map(|i| format!("itm_{i}")).collect::<Vec<_>>();
    let built = |regions, pane| window(regions, &[pane], 400.0).elements().len();

    let sizes = [60, 600];
    let chats = sizes.map(|n| built(chat(n), "chat"));
    let rows = sizes.map(|n| built(notices(&ids(n)), "notifications"));
    println!("elements for 60 and 600: chat {chats:?}, notifications {rows:?}");
    assert!(chats[1] <= chats[0], "chat {chats:?}");
    assert!(rows[1] <= rows[0], "notifications {rows:?}");
}
