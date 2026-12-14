//! fewest-user-steps S10: a fenced block in a thread has a Copy button, and a press copies the
//! block as the source holds it, never the text as drawn.

use crate::support::{self, client_for, thread_only};

use pilot_deck::app::State;
use pilot_deck::client::Query;
use pilot_deck::thread_table;
use rune::{Env, Runtime};
use serde_json::json;

/// A body with an inline span in prose and a two-line PowerShell fence.
const BODY: &str = "Run `pilot test` first, then:\n\n```powershell\nGet-ChildItem -Path C:\\tmp\n$env:PILOT_DECK_DIR = 'x'\n```\n\nDone.\n";

#[test]
fn the_source_gives_each_block_exactly() {
    assert_eq!(
        thread_table::fences(BODY),
        vec!["Get-ChildItem -Path C:\\tmp\n$env:PILOT_DECK_DIR = 'x'".to_string()]
    );
}

/// A question posted with `BODY` through the scratch deck's `deck_post`, drawn as its thread; a
/// press on the one Copy the window draws puts the block on the clipboard, and nothing does before.
#[test]
fn a_copy_press_copies_the_stored_block() {
    let deck = support::Scratch::start();
    let id = support::id_in(&support::tool(
        &deck,
        "deck_post",
        json!({ "kind": "question", "title": "Run this?", "body": BODY, "repo": "C:/work/alpha", "author": "", "options": ["Yes", "No"] }),
    ));
    let client = client_for(&deck);
    let query = Query {
        screen: "thread".into(),
        id: Some(id),
        ..Query::default()
    };
    let view = client.view(&query).expect("the thread's view");
    let state = State {
        view,
        query,
        ..State::default()
    };
    let mut rt = Runtime::new(state, thread_only, (1280.0, 800.0), Env::new(true, 1.0));
    let clipboard = rune::clipboard::memory();
    rt.use_clipboard(&clipboard);
    rt.frame(0.0);

    let copies: Vec<_> = rt
        .elements()
        .into_iter()
        .filter(|e| e.label.as_deref() == Some("Copy") && !e.exiting)
        .collect();
    assert_eq!(
        copies.len(),
        1,
        "the fence has one Copy, the prose span none"
    );
    assert!(clipboard.text().is_none(), "nothing copied before a press");

    let at = copies[0].rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert_eq!(
        clipboard.text().map(|t| t.to_string()).as_deref(),
        Some("Get-ChildItem -Path C:\\tmp\n$env:PILOT_DECK_DIR = 'x'"),
        "the block's two lines, no fence, no shell tag, no trailing newline"
    );
}

#[test]
fn a_body_without_a_fence_gives_none() {
    assert!(
        thread_table::fences("Only `inline` code and prose.\n\n    indented, not fenced\n")
            .is_empty()
    );
}
