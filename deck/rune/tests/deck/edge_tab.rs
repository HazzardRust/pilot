//! rune-web-parity S1: the left edge's word tabs. Which ones a page lists, what the Overview leaves of the
//! saved open set, where a tab takes a press, and when Notifications carries its dot.

use pilot_deck::app::{self, State};
use pilot_deck::layout;
use pilot_deck::prefs::Prefs;
use rune::{Env, Runtime};
use serde_json::json;

use crate::archive_bar::ScratchPrefs;

fn on(run: Option<&str>, open: &[&str]) -> State {
    let mut state = State {
        prefs: Prefs {
            open_panels: open.iter().map(|p| p.to_string()).collect(),
            ..Prefs::default()
        },
        ..State::default()
    };
    state.query.run = run.map(str::to_string);
    state
}

fn window(state: State) -> Runtime<State> {
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt.frame(1.0);
    rt
}

fn height(rt: &Runtime<State>, key: &str) -> f32 {
    let all = rt.elements();
    let found = all.iter().find(|e| e.key.as_deref() == Some(key));
    found.unwrap_or_else(|| panic!("no {key}")).rect[3]
}

const OVERVIEW: [&str; 5] = ["Notifications", "Status", "Agents", "Hand-offs", "Archive"];
const DECK: [&str; 8] = [
    "Notifications",
    "Chat",
    "Status",
    "Agents",
    "Tickets",
    "Closing reports",
    "Hand-offs",
    "Archive",
];

#[test]
fn the_overview_lists_no_repository_panel() {
    assert_eq!(layout::listed(&on(None, &[])), OVERVIEW);
    assert_eq!(layout::listed(&on(Some("run_1"), &[])), DECK);

    // The view lands on the only live deck with none chosen, and says so by the repository it serves.
    let mut landed = on(None, &[]);
    let regions = &mut landed.view.regions;
    regions.insert("tickets".into(), json!({ "repo": null, "groups": [] }));
    assert_eq!(layout::listed(&landed), OVERVIEW);
    let regions = &mut landed.view.regions;
    regions.insert(
        "tickets".into(),
        json!({ "repo": "C:/work/a", "groups": [] }),
    );
    assert_eq!(layout::listed(&landed), DECK);
}

/// The page draws no Chat entry for a deck with neither a session's chat nor a thread of Create's.
#[test]
fn a_deck_with_no_chat_lists_none() {
    let chat = |region: serde_json::Value| {
        let mut state = on(Some("run_1"), &["chat", "~"]);
        state.view.regions.insert("chat".into(), region);
        let shown = layout::is_shown(&state, "chat");
        assert_eq!(layout::listed(&state).contains(&"Chat"), shown);
        shown
    };
    assert!(!chat(json!({ "messages": [], "threads": [] })));
    assert!(chat(
        json!({ "id": "itm_c", "messages": [], "threads": [] })
    ));
    let made = json!([{ "id": "itm_u", "title": "Try it", "href": "/thread/itm_u" }]);
    assert!(chat(json!({ "messages": [], "threads": made })));
}

#[test]
fn a_saved_open_panel_survives_the_overview() {
    let _scratch = ScratchPrefs::new("edge-tab-overview");
    let mut rt = window(on(None, &["chat", "status", "~"]));
    assert!(!layout::listed(&rt.state).contains(&"Chat"));
    assert_eq!(height(&rt, "panel-chat"), 0.0, "Chat shows on the Overview");
    // What media.rs asks before it fetches a chat's files.
    assert!(!layout::is_shown(&rt.state, "chat"), "its files would load");

    // A press there saves the set again, Chat still in it.
    let (x, y) = rt.find("edge-agents").expect("the Agents tab");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0);
    assert!(rt.state.prefs.open_panels.contains("agents"));
    assert!(rt.state.prefs.open_panels.contains("chat"));

    rt.update(|s, _| s.query.run = Some("run_1".into()));
    rt.frame(1.0);
    assert!(layout::listed(&rt.state).contains(&"Chat"));
    assert!(height(&rt, "panel-chat") > 0.0, "Chat is shut on the deck");
    assert!(layout::is_shown(&rt.state, "chat"));
}

#[test]
fn a_press_at_the_windows_edge_opens_the_panel() {
    let _scratch = ScratchPrefs::new("edge-tab-press");
    let mut rt = window(on(None, &["status", "~"]));
    let (_, y) = rt.find("edge-agents").expect("the Agents tab");
    rt.pointer_move(0.5, y);
    rt.pointer_down(0.5, y);
    rt.pointer_up(0.5, y);
    rt.frame(1.0);
    assert!(rt.state.prefs.open_panels.contains("agents"));
}

#[test]
fn a_shut_notifications_marks_news() {
    let dot = |seen: Option<u32>, open: &[&str]| {
        let mut state = on(None, open);
        let threads = json!({ "notices": [], "open": [
            { "id": "itm_000000000001", "title": "a thread", "writes": 3 },
        ] });
        state.view.regions.insert("notifications".into(), threads);
        if let Some(writes) = seen {
            state.prefs.seen.insert("itm_000000000001".into(), writes);
        }
        window(state).find("edge-notifications-news").is_some()
    };
    assert!(dot(Some(2), &["~"]), "written on since it was seen");
    assert!(!dot(Some(3), &["~"]), "nothing since");
    assert!(!dot(None, &["~"]), "never seen");
    assert!(!dot(Some(2), &["notifications", "~"]), "open");
}

#[test]
fn tickets_says_how_many_wait_on_the_user() {
    let words = |rows: serde_json::Value| {
        let mut state = on(Some("run_1"), &["~"]);
        let region = json!({ "repo": "C:/work/a", "groups": [{ "colour": "red", "rows": rows }] });
        state.view.regions.insert("tickets".into(), region);
        let rt = window(state);
        let tab = rt.elements().into_iter();
        let tab = tab.filter(|e| e.key.as_deref() == Some("edge-tickets"));
        tab.filter_map(|e| e.label).collect::<Vec<_>>()
    };
    let step = |own: bool| json!({ "id": "itm_a", "waiting": { "own": own } });
    let plain = json!({ "id": "itm_b" });
    assert_eq!(
        words(json!([step(true), step(true), plain, plain])),
        ["Tickets, 4, 2 waiting on you"]
    );
    // One that only waits for another, and a deck that sends no waiting field.
    assert_eq!(words(json!([step(false), plain])), ["Tickets, 2"]);
    assert_eq!(words(json!([plain, plain])), ["Tickets, 2"]);
}
