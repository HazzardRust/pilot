//! deck-shows-every-ask S1 (spec 4): a thread's body and every message draw the line breaks they
//! were typed with, an agent's as well as the user's; its resolution too (QA round 2, F1).
//! status-line-tabs S5 (spec 9): and nothing in a reply is cut off on the right.

use pilot_deck::app::{self, State};
use pilot_deck::client::{Query, View};
use pilot_deck::regions::reply::Local;
use rune::{Env, Runtime, TextEdit};

use crate::support::texts_of;
use pilot_deck::theme::type_;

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

const WIDTHS: [f32; 4] = [800.0, 1000.0, 1280.0, 1600.0];

/// A table of `columns`, its heads and cells each saying `said`.
fn table(columns: usize, said: &str) -> String {
    let row = |cell: &str| format!("|{}\n", format!(" {cell} |").repeat(columns));
    format!("{}{}{}", row(said), row("---"), row(said))
}

fn long_table() -> String {
    table(
        3,
        "the deck keeps every reply inside its pane and wraps each long cell onto more lines",
    )
}

/// A path of 240 characters with no space to break at, and no `/` or `-` either.
fn long_path() -> String {
    format!("C:\\work\\{}", "folder_name\\".repeat(20))[..240].to_string()
}

fn thread(body: &str, messages: serde_json::Value, resolution: Option<&str>) -> serde_json::Value {
    serde_json::json!({
        "title": "Which port?",
        "kindLine": { "accent": "plain", "state": "pilot", "tone": "pilot", "kind": "question",
            "at": "2026-11-21T11:20:00Z", "owner": "pilot" },
        "nav": { "code": "D1", "position": "1/1", "run": "C:/work/alpha" },
        "body": body,
        "messages": messages,
        "resolution": resolution
    })
}

/// `said` as an agent's reply and then as the user's.
fn replies(said: &str) -> serde_json::Value {
    serde_json::json!([
        { "by": "pilot", "at": "2026-11-21T11:21:00Z", "text": said },
        { "by": "you", "at": "2026-11-21T11:22:00Z", "text": said }
    ])
}

/// The whole window `width` wide on `thread`, tall enough that nothing is scrolled out of sight.
fn window(thread: serde_json::Value, reply: Local, width: f32) -> Runtime<State> {
    let state = State {
        view: View {
            screen: "thread".into(),
            seq: 1,
            regions: [("thread".to_string(), thread)].into_iter().collect(),
        },
        query: Query {
            screen: "thread".into(),
            ..Query::default()
        },
        regions: pilot_deck::regions::Locals {
            reply,
            ..Default::default()
        },
        ..State::default()
    };
    let mut rt = Runtime::new(state, app::view, (width, 4000.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    rt
}

/// The most any text of the thread is cut by: its drawn width less its visible width.
fn hidden_in(rt: &Runtime<State>) -> f32 {
    let all = rt.elements();
    let page = all
        .iter()
        .find(|e| e.key.as_deref() == Some("thread"))
        .expect("the thread");
    let inside = format!("{}/", page.path);
    all.iter()
        .filter(|e| e.text.is_some() && e.path.starts_with(&inside))
        .map(|e| e.rect[2] - e.visible[2])
        .fold(0.0, f32::max)
}

fn hidden(thread: serde_json::Value, reply: Local, width: f32) -> f32 {
    hidden_in(&window(thread, reply, width))
}

/// `hidden` at each of the four window widths.
fn hidden_at_each(thread: &serde_json::Value, reply: impl Fn() -> Local) -> [f32; 4] {
    WIDTHS.map(|width| hidden(thread.clone(), reply(), width))
}

#[test]
fn a_long_table_fits() {
    let view = thread("Fixture.", replies(&long_table()), None);
    let cut = hidden_at_each(&view, Local::default);
    assert!(cut.iter().all(|&px| px < 0.5), "px hidden: {cut:?}");
}

#[test]
fn a_long_path_fits() {
    let view = thread("Fixture.", replies(&long_path()), None);
    let cut = hidden_at_each(&view, Local::default);
    assert!(cut.iter().all(|&px| px < 0.5), "px hidden: {cut:?}");
}

#[test]
fn the_sending_reply_fits() {
    let view = thread("Fixture.", serde_json::json!([]), None);
    let sending = || {
        let mut reply = Local::default();
        reply.draft = TextEdit::new(long_path());
        reply.send("itm_000000000001").expect("a reply to post");
        reply
    };
    let cut = hidden_at_each(&view, sending);
    assert!(cut.iter().all(|&px| px < 0.5), "px hidden: {cut:?}");
}

/// A cell clips a word wider than its column inside the text's own box, which `hidden` cannot see:
/// the path's text must be as many lines tall as its width needs.
#[test]
fn a_path_in_a_cell_wraps() {
    let path = long_path();
    for cell in [path.clone(), format!("`{path}`")] {
        let said = format!("| what | where |\n| --- | --- |\n| report | {cell} |\n");
        let view = thread("Fixture.", replies(&said), None);
        for width in WIDTHS {
            let rt = window(view.clone(), Local::default(), width);
            let all = rt.elements();
            let found = all
                .iter()
                .find(|e| {
                    e.text
                        .as_deref()
                        .is_some_and(|t| t.replace('\u{200B}', "").contains("C:"))
                })
                .expect("the path's text");
            // The cell beside it holds one short word, one line tall.
            let beside = found.path.replace("/c1/", "/c0/");
            let line = all
                .iter()
                .find(|e| e.path == beside)
                .expect("the cell beside")
                .rect[3];
            let drawn = found.rect;
            let natural = natural_width(&path);
            assert!(
                drawn[3] >= (natural / drawn[2]).ceil() * line - 0.5,
                "{cell} at {width}: {drawn:?}, {natural} of path on lines {line} tall"
            );
            assert!(hidden_in(&rt) < 0.5, "{cell} at {width}");
        }
    }
}

/// QA's strings (status-line-tabs S6): each as its source, and the characters it draws.
fn long_words() -> Vec<(String, String)> {
    let path = long_path();
    let slashes = path.replace('\\', "/");
    let name = format!("{}.txt", "a_long_file_name_".repeat(12));
    let letters = "abcdefghij".repeat(20);
    let half = path.len() / 2;
    vec![
        (path.clone(), path.clone()),
        (slashes.clone(), slashes),
        (name.clone(), name),
        (letters.clone(), letters.clone()),
        (format!("`{letters}`"), letters),
        (format!("`{path}`"), path.clone()),
        (
            format!("{}**folder**{}", &path[..half], &path[half..]),
            format!("{}folder{}", &path[..half], &path[half..]),
        ),
        (format!("- {path}"), path.clone()),
        (format!("file:///{path}"), format!("file:///{path}")),
    ]
}

/// How wide `words` is on one line in these windows' own fonts: a bare `measure` takes those of whichever
/// window opened last, on any thread.
fn natural_width(words: &str) -> f32 {
    rune::text::lend(&mut rune::text::TextSystem::default(), || {
        rune::text::measure(words, &[], type_::BODY, None).0
    })
}

/// As in a cell, the text's box stays inside the pane while its letters run past it, so each text
/// holding `word` must be as many lines tall as its width needs, `line` being one line.
fn assert_wraps(rt: &Runtime<State>, word: &str, line: f32, texts: usize, what: &str) {
    let all = rt.elements();
    let found: Vec<_> = all
        .iter()
        .filter(|e| {
            let said = e.text.as_deref().unwrap_or("");
            said.replace('\u{200B}', "").contains(word)
        })
        .collect();
    assert_eq!(found.len(), texts, "{what}: the texts holding it");
    let natural = natural_width(word);
    for e in found {
        assert!(
            e.rect[3] >= (natural / e.rect[2]).ceil() * line - 0.5,
            "{what}: {:?}, {natural} on lines {line} tall",
            e.rect
        );
    }
    assert!(hidden_in(rt) < 0.5, "{what}");
}

/// How tall the one line of a reply saying `short` is.
fn one_line(rt: &Runtime<State>) -> f32 {
    let all = rt.elements();
    all.iter()
        .find(|e| e.text.as_deref() == Some("short"))
        .expect("the reply")
        .rect[3]
}

#[test]
fn a_long_word_wraps() {
    let short = thread("Fixture.", replies("short"), None);
    let line = one_line(&window(short, Local::default(), 1600.0));
    for (said, word) in long_words() {
        let view = thread("Fixture.", replies(&said), None);
        for width in WIDTHS {
            let rt = window(view.clone(), Local::default(), width);
            assert_wraps(&rt, &word, line, 2, &format!("{said} at {width}"));
        }
    }
}

#[test]
fn a_long_word_still_sending_wraps() {
    let view = thread("Fixture.", serde_json::json!([]), None);
    let sending = |said: &str| {
        let mut reply = Local::default();
        reply.draft = TextEdit::new(said.to_string());
        reply.send("itm_000000000001").expect("a reply to post");
        reply
    };
    let line = one_line(&window(view.clone(), sending("short"), 1600.0));
    for word in [long_path(), "abcdefghij".repeat(20)] {
        for width in WIDTHS {
            let rt = window(view.clone(), sending(&word), width);
            assert_wraps(&rt, &word, line, 1, &format!("{word} at {width}"));
        }
    }
}

#[test]
fn the_rest_is_unchanged() {
    let rest = format!(
        "A first message of ordinary words.\n\n{}\n```\nlet port = 4321;\n```\n",
        table(3, "short")
    );
    let view = thread(&rest, replies(&rest), Some(&rest));
    let cut = hidden_at_each(&view, Local::default);
    assert!(cut[1..].iter().all(|&px| px < 0.5), "px hidden: {cut:?}");
}

/// The accepted limit: a column is never narrower than rune-kit's least, so eight of them may
/// pass an 800 wide window, by this much and no more.
#[test]
fn eight_columns_at_800_hide_no_more_than_the_accepted_limit() {
    let view = thread(
        "Fixture.",
        replies(&table(8, "a cell of rather more words than one line holds")),
        None,
    );
    let cut = hidden(view, Local::default(), 800.0);
    assert!(cut < 56.0, "px hidden: {cut}");
}
