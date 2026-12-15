//! deck-media S14 (spec 3, 4): the files on a post itself. An agent's `deck_post` with a picture lists it on the
//! thread's own view, so the window fetches it and draws it under the body, as it does a message's.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::support;

use pilot_deck::app::State;
use pilot_deck::client::Query;
use pilot_deck::regions::media;
use rune::{Env, Runtime};
use serde_json::json;

/// A copy of Rune's own icon in a Claude scratchpad, the one place outside a worktree a post may attach from.
fn scratchpad_png() -> PathBuf {
    let pad = std::env::temp_dir()
        .join("claude")
        .join(format!("pilot-rune-post-{}", std::process::id()))
        .join("scratchpad");
    std::fs::create_dir_all(&pad).expect("a scratchpad");
    let png = pad.join("walk.png");
    std::fs::copy(support::manifest_dir().join("assets/icon.png"), &png).expect("a png");
    png
}

#[test]
fn a_posts_own_picture_is_listed_fetched_and_drawn() {
    let deck = support::Scratch::start();
    let png = scratchpad_png();
    let id = support::id_in(&support::tool(
        &deck,
        "deck_post",
        json!({
            "kind": "question", "title": "Here is the page", "body": "It renders.",
            "repo": "C:/work/alpha", "author": "pilot:pilot-qa",
            "files": [png.to_string_lossy()],
        }),
    ));
    let mut s = State::default();
    s.pending.deck = Some(Arc::new(support::client_for(&deck)));
    s.view = s
        .pending
        .deck
        .as_ref()
        .expect("a client")
        .view(&Query {
            screen: "thread".into(),
            id: Some(id),
            ..Query::default()
        })
        .expect("the thread's view");

    let listed = media::files(&s.view);
    assert_eq!(listed.len(), 1, "the post's picture is listed: {listed:?}");
    let key = format!("media-{}", listed[0].id);

    let mut rt = Runtime::new(
        s,
        support::thread_only,
        (1280.0, 800.0),
        Env::new(true, 1.0),
    );
    let picture_drawn = |rt: &Runtime<State>| {
        rt.elements()
            .into_iter()
            .any(|e| e.key.as_deref() == Some(key.as_str()) && e.role == "image")
    };
    // The window's own poll, as `app::poll` runs `media::poll`: a fetched picture asks for another draw.
    rt.poll = Some(|s, _, _| media::poll(s));
    let start = Instant::now();
    rt.frame(0.0);
    while !picture_drawn(&rt) {
        rt.frame(1.0 / 60.0);
        assert!(
            start.elapsed() < Duration::from_secs(10),
            "the picture is fetched and drawn within 10 s"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    let drawn = rt.elements();
    let picture = drawn
        .iter()
        .find(|e| e.key.as_deref() == Some(key.as_str()))
        .expect("the picture is drawn");
    let body = drawn
        .iter()
        .find(|e| e.key.as_deref() == Some("body"))
        .expect("the body is drawn");
    assert_eq!(picture.role, "image", "a picture, not its file name");
    assert!(
        picture.rect[1] >= body.rect[1] + body.rect[3] - 0.5,
        "under the body: {:?} {:?}",
        picture.rect,
        body.rect
    );
}
