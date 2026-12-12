//! deck-shows-every-ask S5 (spec 6, L5): a walkthrough thread draws where to go and who to be under
//! its body, and its whole step list after the last message, under a quiet `All N steps`.

use pilot_deck::app::State;
use pilot_deck::client::View;
use pilot_deck::regions;
use rune::{Cx, El, Env, Runtime};

fn thread_only(s: &State, cx: &mut Cx<State>) -> El {
    let none = serde_json::Value::Null;
    let v = s.view.regions.get("thread").unwrap_or(&none);
    regions::thread::draw(v, s.regions.reply.echo(), cx)
}

/// Every text the thread draws, in the order drawn, after one frame.
fn drawn(walkthrough: Option<serde_json::Value>) -> Vec<String> {
    let mut thread = serde_json::json!({
        "title": "Try the quote page",
        "kindLine": { "accent": "plain", "state": "pilot", "tone": "pilot", "kind": "walkthrough",
            "at": "2026-11-21T11:20:00Z", "owner": "qa" },
        "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
        "body": "Overview line.",
        "messages": [
            { "by": "qa", "at": "2026-11-21T11:21:00Z", "text": "Batch one." },
            { "by": "you", "at": "2026-11-21T11:22:00Z", "text": "done" },
            { "by": "qa", "at": "2026-11-21T11:23:00Z", "text": "Batch two." }
        ]
    });
    if let Some(w) = walkthrough {
        thread["walkthrough"] = w;
    }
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

fn at(texts: &[String], wanted: &str) -> usize {
    texts
        .iter()
        .position(|t| t.contains(wanted))
        .unwrap_or_else(|| panic!("{wanted:?} is drawn: {texts:?}"))
}

#[test]
fn a_walkthrough_draws_where_to_go_and_all_its_steps_after_the_messages() {
    let steps: Vec<String> = (1..=8)
        .map(|n| format!("Screen {n} → it shows {n}"))
        .collect();
    let texts = drawn(Some(serde_json::json!({
        "url": "http://127.0.0.1:5173/quotes",
        "login": "the QA account in .env.local",
        "dir": "D:\\work\\pilot",
        "steps": steps
    })));

    let body = at(&texts, "Overview line.");
    let url = at(&texts, "http://127.0.0.1:5173/quotes");
    let login = at(&texts, "the QA account in .env.local");
    let first_message = at(&texts, "Batch one.");
    let last_message = at(&texts, "Batch two.");
    let all = at(&texts, "All 8 steps");
    assert!(
        body < url && url < login && login < first_message,
        "URL and login under the body, before the messages: {texts:?}"
    );
    assert!(
        last_message < all,
        "the step list after the last message: {texts:?}"
    );
    assert!(
        texts.iter().any(|t| t.contains("D:\\work\\pilot")),
        "the dir line: {texts:?}"
    );
    for n in 1..=8 {
        let step = at(&texts, &format!("{n}. Screen {n} → it shows {n}"));
        assert!(all < step, "step {n} under All 8 steps: {texts:?}");
    }
}

#[test]
fn a_thread_with_no_walkthrough_draws_no_step_list() {
    let texts = drawn(None);
    assert!(
        !texts.iter().any(|t| t.starts_with("All ")),
        "no step list: {texts:?}"
    );
}
