//! deck-shows-every-ask S5 (spec 6, L5) and deck-media S20 (spec 20): a walkthrough thread draws
//! where to go and who to be under its body, then its step list under a quiet `All N steps`, before
//! the messages.

use pilot_deck::app::State;
use rune::{Env, Runtime};

use crate::support::{texts_of, thread_only};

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
    texts_of(thread)
}

fn at(texts: &[String], wanted: &str) -> usize {
    texts
        .iter()
        .position(|t| t.contains(wanted))
        .unwrap_or_else(|| panic!("{wanted:?} is drawn: {texts:?}"))
}

#[test]
fn a_walkthrough_draws_its_one_list_under_the_overview() {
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
    let all = at(&texts, "All 8 steps");
    assert!(
        body < url && url < login && login < all && all < first_message,
        "URL, login and the list under the body, before the messages: {texts:?}"
    );
    assert_eq!(
        at(&texts, "Batch two."),
        texts.len() - 1,
        "nothing is drawn after the messages: {texts:?}"
    );
    assert!(
        texts.iter().any(|t| t.contains("D:\\work\\pilot")),
        "the dir line: {texts:?}"
    );
    assert!(
        texts.iter().any(|t| t == "Working directory"),
        "the dir line's label matches the HTML page's: {texts:?}"
    );
    for n in 1..=8 {
        let step = at(&texts, &format!("{n}. Screen {n} → it shows {n}"));
        assert!(
            all < step && step < first_message,
            "step {n} under All 8 steps: {texts:?}"
        );
    }
}

#[test]
fn a_command_step_is_drawn_after_the_line_it_runs_in() {
    let texts = drawn(Some(serde_json::json!({
        "dir": "D:\\work\\pilot",
        "shell": "PowerShell",
        "where": "PowerShell · D:\\work\\pilot",
        "steps": ["Open the app → the page shows", "Run `npm test` → it passes"],
        "commands": [false, true]
    })));

    let wheres: Vec<usize> = texts
        .iter()
        .enumerate()
        .filter(|(_, t)| *t == "PowerShell · D:\\work\\pilot")
        .map(|(i, _)| i)
        .collect();
    assert_eq!(wheres.len(), 1, "the where line is drawn once: {texts:?}");
    let first = at(&texts, "1. Open the app");
    let second = at(&texts, "2. Run `npm test`");
    assert!(
        first < wheres[0] && wheres[0] < second,
        "the where line sits before step 2 only: {texts:?}"
    );
}

#[test]
fn no_command_step_draws_no_where_line() {
    let texts = drawn(Some(serde_json::json!({
        "where": "PowerShell · D:\\work\\pilot",
        "steps": ["Open the app → the page shows", "Press Save → it saves"],
        "commands": [false]
    })));
    assert!(
        !texts.iter().any(|t| t.starts_with("PowerShell")),
        "no step is marked a command: {texts:?}"
    );
}

#[test]
fn a_thread_with_no_walkthrough_draws_no_step_list() {
    let texts = drawn(None);
    assert!(
        !texts.iter().any(|t| t.starts_with("All ")),
        "no step list: {texts:?}"
    );
}

/// The rect of the one element drawing exactly `words`, as `[x, y, w, h]`.
fn rect_of(rt: &mut Runtime<State>, words: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|e| e.text.as_deref() == Some(words))
        .unwrap_or_else(|| panic!("{words:?} is drawn"))
        .rect
}

#[test]
fn a_long_login_wraps_inside_the_window_beside_its_label() {
    let login = "Open the printed address, then paste the token from \
        C:\\Users\\someone\\AppData\\Local\\pilot\\scratch\\deck-0123456789abcdef\\token.txt \
        and press Enter \u{2192} your tickets are listed on the left of the window";
    let mut view = pilot_deck::client::View::default();
    view.regions.insert(
        "thread".into(),
        serde_json::json!({
            "title": "Try it",
            "kindLine": { "accent": "plain", "state": "pilot", "tone": "pilot", "kind": "walkthrough",
                "at": "2026-11-21T11:20:00Z", "owner": "qa" },
            "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
            "body": "Overview line.",
            "messages": [],
            "walkthrough": { "login": login }
        }),
    );
    let state = State {
        view,
        ..State::default()
    };
    let width = 480.0;
    let mut rt = Runtime::new(state, thread_only, (width, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);

    let label = rect_of(&mut rt, "Login");
    let said = rect_of(&mut rt, login);
    assert!(
        said[0] + said[2] <= width,
        "the login stays inside the window: {said:?}"
    );
    assert!(said[3] > 2.0 * label[3], "on several lines: {said:?}");
    assert!(
        label[0] + label[2] <= said[0] && (label[1] - said[1]).abs() < 4.0,
        "the label beside its first line: {label:?} {said:?}"
    );
}
