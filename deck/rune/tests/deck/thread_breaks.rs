//! deck-shows-every-ask S1 (spec 4): a thread's body and every message draw the line breaks they
//! were typed with, an agent's as well as the user's.

use pilot_deck::app::State;
use pilot_deck::client::View;
use pilot_deck::regions;
use rune::{Cx, El, Env, Runtime};

fn thread_only(s: &State, cx: &mut Cx<State>) -> El {
    let none = serde_json::Value::Null;
    let v = s.view.regions.get("thread").unwrap_or(&none);
    rune::col()
        .child(regions::thread::head(v, cx))
        .child(regions::thread::draw(v, s.regions.reply.echo(), cx))
}

/// Every text the thread draws, after one frame.
fn drawn(body: &str, messages: serde_json::Value) -> Vec<String> {
    let thread = serde_json::json!({
        "title": "Walkthrough",
        "kindLine": { "accent": "plain", "state": "pilot", "tone": "pilot", "kind": "question",
            "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
        "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
        "body": body,
        "messages": messages
    });
    let mut view = View::default();
    view.regions.insert("thread".into(), thread);
    let s = State {
        view,
        ..State::default()
    };
    let mut rt = Runtime::new(s, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.elements().into_iter().filter_map(|e| e.text).collect()
}

#[test]
fn a_bodys_eight_typed_lines_draw_as_eight() {
    let body = (1..=8)
        .map(|n| format!("step {n}"))
        .collect::<Vec<_>>()
        .join("\n");
    let texts = drawn(&body, serde_json::json!([]));
    assert!(
        texts.contains(&body),
        "the eight lines kept their breaks: {texts:?}"
    );
}

#[test]
fn an_agent_message_keeps_its_lines() {
    let messages = serde_json::json!([
        { "by": "pilot", "at": "2026-11-21T11:24:00Z", "text": "first\nsecond\nthird" }
    ]);
    let texts = drawn("Fixture.", messages);
    assert!(
        texts.iter().any(|t| t == "first\nsecond\nthird"),
        "the agent's three lines: {texts:?}"
    );
}
