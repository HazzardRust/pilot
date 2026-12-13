//! deck-shows-every-ask S1 (spec 4): a thread's body and every message draw the line breaks they
//! were typed with, an agent's as well as the user's; its resolution too (QA round 2, F1).

use crate::support::texts_of;

/// Every text the thread draws, after one frame.
fn drawn(body: &str, messages: serde_json::Value) -> Vec<String> {
    texts_of(serde_json::json!({
        "title": "Walkthrough",
        "kindLine": { "accent": "plain", "state": "pilot", "tone": "pilot", "kind": "question",
            "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
        "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
        "body": body,
        "messages": messages
    }))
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
fn a_resolution_keeps_its_typed_lines() {
    let texts = texts_of(serde_json::json!({
        "title": "Walkthrough",
        "kindLine": { "accent": "plain", "state": "resolved", "tone": "done", "kind": "question",
            "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
        "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
        "body": "Fixture.",
        "messages": [],
        "resolution": "first\nsecond\nthird"
    }));
    assert!(
        texts.iter().any(|t| t == "first\nsecond\nthird"),
        "the resolution's three lines: {texts:?}"
    );
}
