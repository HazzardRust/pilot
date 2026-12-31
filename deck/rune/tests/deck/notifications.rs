//! rune-deck-ui S10 (spec 2, 3): what the user hid stays hidden across a restart (A4), kept in the
//! window's own prefs file and never the store; and the panel's × and Mark all seen clear the deck's
//! notices through the page's own routes, read back through `/api/view`.

use crate::support;

use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use pilot_deck::act_deck::DeckAction;
use pilot_deck::app::{self, State};
use pilot_deck::client::{Client, Query};
use pilot_deck::prefs::Prefs;
use pilot_deck::regions::notifications;
use rune::runtime::ElementInfo;
use rune::{Env, Runtime};
use serde_json::json;
use support::{Scratch, client_for, client_on, question, taken, tool};

/// The ids of the notices the view lists, as the panel reads them.
fn notices(client: &Client) -> Vec<String> {
    let view = client.view(&Query::default()).expect("a view");
    view.regions["notifications"]["notices"]
        .as_array()
        .expect("notices")
        .iter()
        .map(|one| one["id"].as_str().expect("an id").to_string())
        .collect()
}

/// A question an agent closed, which leaves a notice.
fn closed(deck: &support::Scratch, repo: &str) -> String {
    let id = question(deck, repo);
    tool(
        deck,
        "deck_resolve",
        json!({ "id": id, "resolution": "decided", "author": "" }),
    );
    id
}

/// A directory of this test's own under the system temp dir, empty.
fn scratch_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("pilot-deck-prefs-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("a temp dir");
    dir
}

fn some_prefs() -> Prefs {
    let mut prefs = Prefs::default();
    prefs.seen.insert("itm_0000000000b1".into(), 3);
    prefs
        .folds
        .entry("C:/work/alpha".into())
        .or_default()
        .insert("S2 the second".into());
    prefs.open_panels.insert("notifications".into());
    prefs.side_width = Some(240.5);
    prefs.hidden_reports.insert("itm_0000000000r1".into());
    prefs
}

#[test]
fn prefs_survive_a_restart() {
    let dir = scratch_dir("restart");
    let prefs = some_prefs();

    prefs.save(&dir).expect("the prefs save");

    assert_eq!(Prefs::load(&dir), prefs);
    assert!(
        dir.join("rune-deck.json").is_file(),
        "the window's own file, beside the store"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_missing_or_corrupt_file_loads_default() {
    let dir = scratch_dir("corrupt");

    assert_eq!(Prefs::load(&dir), Prefs::default(), "no file yet");

    std::fs::write(dir.join("rune-deck.json"), "{\"seen\": [1, 2").expect("a corrupt file");
    assert_eq!(Prefs::load(&dir), Prefs::default(), "a corrupt file");

    std::fs::write(
        dir.join("rune-deck.json"),
        "{\"seen\": {\"itm_0000000000b1\": \"three\"}}",
    )
    .expect("a file of the wrong shape");
    assert_eq!(
        Prefs::load(&dir),
        Prefs::default(),
        "a file of the wrong shape"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn seen_hides_until_the_next_write() {
    let dir = scratch_dir("seen");
    let thread = "itm_0000000000b1";
    let mut prefs = Prefs::default();
    notifications::mark_seen(&mut prefs, thread, 3);
    prefs.save(&dir).expect("the prefs save");

    let after_restart = Prefs::load(&dir);

    assert!(
        !notifications::shown(&after_restart, thread, 3),
        "hidden at the write it was seen at"
    );
    assert!(
        notifications::shown(&after_restart, thread, 4),
        "back when the pilot writes again"
    );
    assert!(
        notifications::shown(&after_restart, "itm_0000000000b2", 1),
        "a thread never seen is shown"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn the_x_and_mark_all_seen_clear_the_decks_notices() {
    let deck = support::Scratch::start();
    let first = closed(&deck, "C:/work/alpha");
    let client = client_for(&deck);
    assert_eq!(
        notices(&client),
        std::slice::from_ref(&first),
        "an agent's close is listed"
    );

    taken(
        client
            .act(&DeckAction::ClearNotice { id: first })
            .expect("an answer"),
    );
    assert!(notices(&client).is_empty(), "the × clears it");

    let more = [
        closed(&deck, "C:/work/alpha"),
        closed(&deck, "C:/work/beta"),
    ];
    assert_eq!(notices(&client).len(), more.len(), "two more are listed");
    let all = DeckAction::ClearNotices { ids: more.to_vec() };
    taken(client.act(&all).expect("an answer"));
    assert!(notices(&client).is_empty(), "Mark all seen clears them all");
}

/// The window over `shown`'s overview with the Notifications panel open, its posts going to `posts`.
fn window(shown: &Scratch, posts: Client) -> Runtime<State> {
    let view = client_for(shown)
        .view(&Query::default())
        .expect("the scratch deck's view");
    let mut state = State {
        view,
        ..State::default()
    };
    state.prefs.open_panels.insert("notifications".into());
    state.pending.deck = Some(Arc::new(posts));
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

fn find(rt: &Runtime<State>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some(key))
}

fn press(rt: &mut Runtime<State>, key: &str) {
    let at = find(rt, key)
        .unwrap_or_else(|| panic!("no element {key}"))
        .rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
}

fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements().into_iter().filter_map(|e| e.text).collect()
}

#[test]
fn mark_all_seen_leaves_a_notice_it_never_drew() {
    let deck = Scratch::start();
    let drawn = closed(&deck, "C:/work/alpha");
    let client = client_for(&deck);
    let mut rt = window(&deck, client_for(&deck));
    let late = closed(&deck, "C:/work/beta");

    press(&mut rt, "notifications-mark-all");

    let start = Instant::now();
    while notices(&client).contains(&drawn) {
        assert!(start.elapsed() < Duration::from_secs(5), "never cleared");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(notices(&client), [late], "the one never drawn stays");
}

#[test]
fn a_refused_notice_clear_says_so() {
    let shown = Scratch::start();
    let id = closed(&shown, "C:/work/alpha");
    // A second deck, which has no such thread: it refuses the clear in its own words.
    let other = Scratch::start();
    let mut rt = window(&shown, client_for(&other));
    let words = format!("no item {id} on the deck");

    press(&mut rt, "notice-0-clear");
    let start = Instant::now();
    while !texts(&rt).contains(&words) {
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "no {words:?} among {:?}",
            texts(&rt)
        );
        std::thread::sleep(Duration::from_millis(20));
        rt.update(|s, tx| {
            app::poll(s, 0.0, tx);
        });
        rt.frame(1.0 / 60.0);
    }

    assert_eq!(
        find(&rt, "notice-0-refused").and_then(|e| e.text),
        Some(words),
        "the refusal is drawn under the × that sent it"
    );
    assert!(
        !texts(&rt).iter().any(|text| text == "deck not running"),
        "a refusal is not the deck being down"
    );
}

#[test]
fn a_press_is_drawn_before_the_deck_answers() {
    let deck = Scratch::start();
    closed(&deck, "C:/work/alpha");
    // A deck that takes the post and never answers it.
    let holds = std::net::TcpListener::bind("127.0.0.1:0").expect("a port");
    let port = holds.local_addr().expect("an address").port();
    let mut rt = window(&deck, client_on(&deck, port));
    assert!(
        find(&rt, "notice-0-clear").expect("the ×").focusable,
        "the × can be pressed"
    );

    let start = Instant::now();
    press(&mut rt, "notice-0-clear");
    let took = start.elapsed();

    assert!(
        took < Duration::from_secs(1),
        "the press waited {took:?} on the post"
    );
    assert!(
        !find(&rt, "notice-0-clear").expect("the ×").focusable,
        "the pressed × is drawn sent in the next frame"
    );
    drop(holds);
}

#[test]
fn a_closed_notice_reads_kind_title_and_resolution() {
    let notices = json!({ "notices": [
        { "id": "itm_000000000001", "kind": "question", "title": "Which port?", "resolution": "A, the default" },
        { "id": "itm_000000000002", "title": "Bare" },
    ], "open": [] });
    let mut state = State {
        view: pilot_deck::client::View {
            screen: "home".into(),
            seq: 1,
            regions: [("notifications".to_string(), notices)]
                .into_iter()
                .collect(),
        },
        ..State::default()
    };
    state.prefs.open_panels.insert("notifications".into());
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);

    let shown = texts(&rt);
    for want in ["question · Which port? · A, the default", "Bare"] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
}

#[test]
fn an_open_row_ends_with_its_tab() {
    let open = json!({ "notices": [], "open": [
        { "id": "itm_000000000001", "title": "Which port?", "writes": 1, "tab": "kettle" },
        { "id": "itm_000000000002", "title": "Bare", "writes": 1, "tab": "" },
    ] });
    let mut state = State {
        view: pilot_deck::client::View {
            screen: "home".into(),
            seq: 1,
            regions: [("notifications".to_string(), open)].into_iter().collect(),
        },
        ..State::default()
    };
    state.prefs.open_panels.insert("notifications".into());
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);

    let shown = texts(&rt);
    for want in ["Which port? · kettle", "Bare"] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
}

/// Spec 2 for a long title: the row wraps, as the page's `.notice` does, so its " · <tab>" is never
/// cut off by an ellipsis; a row of one short line stays one line tall.
#[test]
fn a_long_open_row_wraps_and_keeps_its_tab() {
    let long = "A question whose title runs far past the width of the side pane it is listed in";
    let open = json!({ "notices": [], "open": [
        { "id": "itm_000000000001", "title": long, "writes": 1, "tab": "qa-repo-c" },
        { "id": "itm_000000000002", "title": "Bare", "writes": 1, "tab": "kettle" },
    ] });
    let mut state = State {
        view: pilot_deck::client::View {
            screen: "home".into(),
            seq: 1,
            regions: [("notifications".to_string(), open)].into_iter().collect(),
        },
        ..State::default()
    };
    state.prefs.open_panels.insert("notifications".into());
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);

    let height = |key: &str| {
        rt.elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(key))
            .unwrap_or_else(|| panic!("no {key} drawn"))
            .rect[3]
    };
    let (long_row, short_row) = (height("open-0"), height("open-1"));
    assert!(
        long_row > short_row * 1.5,
        "the long row is {long_row} tall, the one-line row {short_row}: cut to one line"
    );
}

#[test]
fn opening_a_thread_marks_it_seen() {
    let deck = Scratch::start();
    let id = question(&deck, "C:/work/alpha");
    let mut rt = window(&deck, client_for(&deck));
    let client = client_for(&deck);
    // Last: it holds the environment, which each client above is read from.
    let _scratch = crate::archive_bar::ScratchPrefs::new("notifications-opened");
    let count = |rt: &Runtime<State>| {
        let tab = find(rt, "edge-notifications").expect("the tab");
        tab.label.expect("its words")
    };
    assert_eq!(count(&rt), "Notifications, 1");

    rt.update(|s, _| notifications::seen(s, &id));
    rt.frame(1.0);
    assert_eq!(count(&rt), "Notifications");

    // The pilot writes on it again, and the window's next view says so.
    tool(
        &deck,
        "deck_reply",
        json!({ "id": id, "text": "one more thing", "author": "" }),
    );
    let view = client.view(&Query::default()).expect("a view");
    rt.update(|s, _| s.view = view);
    rt.frame(2.0);
    assert_eq!(count(&rt), "Notifications, 1");

    // The press on its row opens it, which is what sees it.
    press(&mut rt, "open-0");
    rt.frame(3.0);
    assert_eq!(rt.state.query.id.as_deref(), Some(id.as_str()));
    assert_eq!(count(&rt), "Notifications");
}
