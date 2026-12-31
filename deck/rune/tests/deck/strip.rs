//! The window's right edge (rune-web-parity S3), which took the ⋯ menu's place: its tabs are the view's, Create
//! checks the name as the daemon does before Next, the toggle sets the query, and a create opens the new thread.
//! Every press that posts runs against a scratch daemon, never 4321, and that daemon refuses Start before a spawn.

use crate::support;

use std::sync::Arc;
use std::time::{Duration, Instant};

use pilot_deck::act::Acted;
use pilot_deck::act_deck::DeckAction;
use pilot_deck::app::{self, State};
use pilot_deck::client::{Error, Query, View};
use pilot_deck::regions::strip::{self, Local};
use rune::{Env, Key, KeyEvent, Mods, Runtime, TextEdit};
use serde_json::{Value, json};

fn view_with(strip: Value) -> View {
    View {
        screen: "home".into(),
        seq: 99,
        regions: [("strip".to_string(), strip)].into_iter().collect(),
    }
}

fn key(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(1.0);
}

/// What `stripView` answers for an ended tab, D2, that holds no ticket.
fn ended_tab() -> Value {
    json!({
        "all": false,
        "tab": { "repo": "C:/work/ended", "code": "D2" },
        "create": {},
        "start": "start",
        "close": true,
        "alerts": { "weekly": true },
    })
}

fn on(strip: Value) -> State {
    State {
        view: view_with(strip),
        ..State::default()
    }
}

fn frame(state: State) -> Runtime<State> {
    let mut rt = Runtime::new(state, app::view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    rt
}

fn texts(rt: &Runtime<State>) -> Vec<String> {
    rt.elements()
        .into_iter()
        .filter_map(|element| element.text)
        .collect()
}

/// Presses `key` once the layout has settled, so a control still springing into place is where it lands.
fn press(rt: &mut Runtime<State>, key: &str) {
    rt.frame(1.0);
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} drawn"));
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
}

fn naming(words: &str) -> Local {
    Local {
        naming: Some(TextEdit::new(words)),
        ..Local::default()
    }
}

#[test]
fn create_checks_the_name_before_next() {
    let too_long = "a".repeat(61);
    for bad in [
        "",
        "   ",
        "rm -rf /",
        "a;b",
        "naïve",
        "tab\there",
        too_long.as_str(),
    ] {
        let mut local = naming(bad);
        assert!(!local.can_next(), "{bad:?} lets Next through");
        local.next();
        assert!(!local.sure, "{bad:?} reached the confirm");
        assert_eq!(local.confirm("C:/work/ended"), None);
    }
    let sixty = "b".repeat(60);
    for good in ["Fix the kettle", "a", "x_y-z 9", " padded ", sixty.as_str()] {
        let mut local = naming(good);
        assert!(local.can_next(), "{good:?} is a name the daemon takes");
        local.next();
        assert!(local.sure);
    }
}

#[test]
fn next_pressed_on_a_bad_name_stays_on_the_name() {
    let mut rt = frame(on(ended_tab()));
    press(&mut rt, "edge-create");
    rt.update(|s, _| {
        s.regions.strip.naming = Some(TextEdit::new("no/slashes"));
    });
    rt.frame(0.0);

    press(&mut rt, "strip-next");

    let mut sure = true;
    rt.update(|s, _| sure = s.regions.strip.sure);
    assert!(!sure, "Next is disabled on a name the daemon refuses");
}

#[test]
fn a_create_posts_what_the_name_checked_and_opens_the_new_thread_once_taken() {
    let mut state = State {
        view: view_with(ended_tab()),
        ..State::default()
    };
    state.regions.strip = naming("  Fix the kettle ");
    state.regions.strip.next();

    assert_eq!(
        state.regions.strip.confirm("C:/work/ended"),
        Some(DeckAction::Create {
            name: "Fix the kettle".into(),
            repo: "C:/work/ended".into()
        })
    );
    strip::create(&mut state, "C:/work/ended");
    assert!(state.pending.is_sent("strip-confirm"), "Create is out");

    let taken = Ok(Acted::Taken {
        location: "/thread/itm_0000000000ab".into(),
    });
    strip::answered(&mut state, "strip-confirm", &taken);

    assert_eq!(state.query.screen, "thread");
    assert_eq!(state.query.id.as_deref(), Some("itm_0000000000ab"));
    assert!(
        state.regions.strip.naming.is_none(),
        "Create closes once taken"
    );
}

#[test]
fn creating_in_the_window_opens_the_scratch_decks_new_thread() {
    let deck = support::Scratch::start();
    ureq::post(format!("{}/api/runs", deck.url))
        .header(
            "Authorization",
            format!("Bearer {}", support::secret(&deck)),
        )
        .send_json(json!({ "repo": "C:/work/alpha", "pid": deck.pid }))
        .expect("the run registers");
    let tab = json!({ "all": false, "tab": { "repo": "C:/work/alpha", "code": "D1" }, "create": {}, "close": false, "alerts": { "weekly": true } });
    let mut state = State {
        view: view_with(tab),
        ..State::default()
    };
    state.pending.deck = Some(Arc::new(support::client_for(&deck)));
    let mut rt = frame(state);

    press(&mut rt, "edge-create");
    rt.update(|s, _| s.regions.strip.naming = Some(TextEdit::new("Try the strip")));
    rt.frame(0.0);
    press(&mut rt, "strip-next");
    press(&mut rt, "strip-confirm");
    let deadline = Instant::now() + Duration::from_secs(10);
    while rt.state.query.screen != "thread" {
        assert!(Instant::now() < deadline, "the create never answered");
        std::thread::sleep(Duration::from_millis(20));
        rt.update(|s, tx| {
            app::poll(s, 0.0, tx);
        });
    }

    let (mut screen, mut id) = (String::new(), None);
    rt.update(|s, _| {
        screen = s.query.screen.clone();
        id = s.query.id.clone();
    });
    assert_eq!(screen, "thread");
    let id = id.expect("the new thread's id");
    let made = support::item(&deck, &id);
    assert_eq!(made["title"], "Try the strip");
    // The server returns a repo in its native spelling (portable-store S1).
    assert_eq!(made["repo"], r"C:\work\alpha");
}

/// deck-message-events S8 (spec 7, E22): the window pauses a running deck and resumes a paused one,
/// drawing the deck's own view each time.
#[test]
fn the_window_pauses_the_deck_and_resumes_it() {
    let deck = support::Scratch::start();
    let client = Arc::new(support::client_for(&deck));
    let read = || client.view(&Query::default()).expect("the deck's view");
    let mut state = State {
        view: read(),
        ..State::default()
    };
    state.pending.deck = Some(client.clone());
    let mut rt = frame(state);
    let paused = |rt: &Runtime<State>| texts(rt).iter().any(|t| t.starts_with("Deck paused since"));
    assert!(texts(&rt).iter().any(|t| t == "PAUSE DECK"));
    assert!(!paused(&rt), "a running deck says no pause");

    for (now_paused, offers) in [(true, "RESUME DECK"), (false, "PAUSE DECK")] {
        press(&mut rt, "edge-pause");
        let deadline = Instant::now() + Duration::from_secs(10);
        while read().regions["strip"]["pause"].is_null() == now_paused {
            assert!(Instant::now() < deadline, "the deck never took {offers:?}");
            std::thread::sleep(Duration::from_millis(20));
        }
        while rt.state.pending.is_sent("edge-pause") {
            assert!(Instant::now() < deadline, "the press never answered");
            rt.update(|s, tx| {
                app::poll(s, 0.0, tx);
            });
        }
        rt.update(|s, _| s.view = read());
        rt.frame(0.0);
        rt.frame(1.0);
        assert_eq!(paused(&rt), now_paused);
        assert!(texts(&rt).iter().any(|t| t == offers), "{:?}", texts(&rt));
    }
}

/// What the window draws at `key`.
fn drawn_at(rt: &Runtime<State>, key: &str) -> rune::runtime::ElementInfo {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("no {key} drawn"))
}

/// Moves over `key`, lets the tint ease in, and reads what the window then shows there.
fn hover_of(rt: &mut Runtime<State>, key: &str) -> (f32, rune::Cursor) {
    let [x, y, w, h] = drawn_at(rt, key).visible;
    rt.pointer_move(x + w / 2.0, y + h / 2.0);
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
    (drawn_at(rt, key).hover, rt.cursor())
}

#[test]
fn a_disabled_strip_button_does_not_hover() {
    let mut rt = frame(on(ended_tab()));
    press(&mut rt, "edge-create");
    rt.update(|s, _| s.regions.strip.naming = Some(TextEdit::new("no/slashes")));
    rt.frame(1.0);
    let (tint, cursor) = hover_of(&mut rt, "strip-next");
    assert_eq!(tint, 0.0, "a disabled Next tints");
    assert_ne!(
        cursor,
        rune::Cursor::Pointer,
        "a disabled Next is a pointer"
    );
}

/// The words on the edge's tabs, top to bottom.
fn edge(rt: &Runtime<State>) -> Vec<String> {
    let mut tabs: Vec<_> = rt
        .elements()
        .into_iter()
        .filter(|e| e.path.contains("/edge-right/") && e.role == "button" || e.role == "switch")
        .collect();
    tabs.sort_by(|a, b| a.rect[1].total_cmp(&b.rect[1]));
    tabs.into_iter().filter_map(|e| e.label).collect()
}

/// Spec 1, F12-F15, F36-F38: every press the page's strip has stands on the edge, and a thread's has Open alone.
#[test]
fn the_edge_draws_the_views_tabs() {
    let ended = [
        "Open",
        "Create",
        "Start",
        "Close",
        "Weekly alerts on",
        "Pause deck",
    ];
    assert_eq!(edge(&frame(on(ended_tab()))), ended);

    let live = json!({ "all": true, "tab": { "repo": "C:/work/live", "code": "D1" }, "create": {}, "close": false, "alerts": { "weekly": false }, "pause": { "at": "2020-01-01T00:00:00.000Z" } });
    let live_edge = ["All", "Create", "Weekly alerts off", "Resume deck"];
    assert_eq!(edge(&frame(on(live))), live_edge);

    let mut thread = on(ended_tab());
    thread.query.screen = "thread".into();
    assert_eq!(edge(&frame(thread)), ["Open"]);
    assert_eq!(edge(&frame(on(Value::Null))), [""; 0], "no strip to read");
}

#[test]
fn the_toggle_flips_the_scope() {
    let mut rt = frame(on(ended_tab()));
    press(&mut rt, "edge-toggle");
    assert!(rt.state.query.all, "Open pressed lists everything");
    press(&mut rt, "edge-toggle");
    assert!(!rt.state.query.all, "and pressed again, the queue alone");
}

/// Start and Close ask in a box first; its Confirm posts, and Escape, Cancel or a press outside posts nothing.
#[test]
fn start_and_close_ask_before_they_post() {
    // The client's own port answers nothing here: a post is seen as sent, never taken.
    for (tab, says) in [("edge-start", "Start D2?"), ("edge-close", "Close D2?")] {
        let mut rt = frame(on(ended_tab()));
        let asked = |rt: &Runtime<State>| texts(rt).iter().any(|t| t.starts_with(says));
        let shut = |rt: &mut Runtime<State>, how: &str| {
            rt.frame(1.0);
            assert!(!asked(rt), "{how} leaves {tab} asking");
            assert!(!rt.state.pending.is_sent(tab), "{how} posts {tab}");
        };
        press(&mut rt, tab);
        assert!(asked(&rt), "{tab} asks nothing: {:?}", texts(&rt));
        assert!(!rt.state.pending.is_sent(tab), "{tab} posts at once");
        let boxed = drawn_at(&rt, "strip-box").rect;
        let words = rt
            .elements()
            .into_iter()
            .find(|e| e.text.as_deref().is_some_and(|t| t.starts_with(says)));
        let words = words.expect("the question").rect;
        assert!(
            words[0] + words[2] <= boxed[0] + boxed[2],
            "{words:?} runs out of {boxed:?}"
        );
        key(&mut rt, Key::Escape);
        shut(&mut rt, "Escape");
        press(&mut rt, tab);
        press(&mut rt, "strip-cancel");
        shut(&mut rt, "Cancel");
        press(&mut rt, tab);
        let [x, y, w, h] = drawn_at(&rt, "centre").rect;
        rt.pointer_move(x + w / 3.0, y + h - 8.0);
        rt.pointer_down(x + w / 3.0, y + h - 8.0);
        rt.pointer_up(x + w / 3.0, y + h - 8.0);
        shut(&mut rt, "a press outside");
        press(&mut rt, tab);
        press(&mut rt, "strip-session-confirm");
        assert!(rt.state.pending.is_sent(tab), "the Confirm posts {tab}");
    }
}

/// Each refused press is said in the deck's words beside its own tab, and a refused Create keeps the name.
#[test]
fn a_refusal_is_said_beside_the_tab_pressed() {
    let reason = "not on this deck".to_string();
    let refused = Ok(Acted::Refused { reason });
    let start = Ok(Acted::Taken {
        location: "/?run=C%3A%2Fwork%2Fended&sessionRefused=not%20on%20this%20deck".into(),
    });
    for (key, tab, answer) in [
        ("strip-confirm", "edge-create", &refused),
        ("edge-start", "edge-start", &start),
        ("edge-close", "edge-close", &refused),
        ("edge-alerts", "edge-alerts", &refused),
        ("edge-pause", "edge-pause", &refused),
    ] {
        let mut state = on(ended_tab());
        if key == "strip-confirm" {
            state.regions.strip = naming("Fix the kettle");
            state.regions.strip.next();
        }
        let mut rt = frame(state);
        rt.update(|s, _| strip::answered(s, key, answer));
        rt.frame(1.0);
        assert_eq!(
            drawn_at(&rt, "strip-refused").text.as_deref(),
            Some("not on this deck")
        );
        let (words, tab) = (drawn_at(&rt, "strip-box").rect, drawn_at(&rt, tab).rect);
        assert!(
            words[0] + words[2] <= tab[0] + 0.5,
            "{key}: {words:?} covers {tab:?}"
        );
        assert_eq!(rt.state.query.screen, "home");
        let name = rt.state.regions.strip.naming.as_ref();
        assert_eq!(name.is_some(), key == "strip-confirm", "{key}: the name");
        rt.update(|s, _| strip::answered(s, key, &Err(Error::Status(500))));
        assert!(
            rt.state.regions.strip.refused.is_some(),
            "an unreachable deck is said too"
        );
    }
}

/// A refusal that lands once its tab has left the screen shuts nothing out, and is said when the tab is back.
#[test]
fn a_refusal_waits_for_its_tab() {
    let reason = "not on this deck".to_string();
    let refused = Ok(Acted::Refused { reason });
    for key in [
        "strip-confirm",
        "edge-start",
        "edge-close",
        "edge-alerts",
        "edge-pause",
    ] {
        let mut rt = frame(on(ended_tab()));
        rt.update(|s, _| s.query.screen = "thread".into());
        rt.update(|s, _| strip::answered(s, key, &refused));
        rt.frame(1.0);
        assert!(rt.find("strip-box").is_none(), "{key}: a box with no tab");
        press(&mut rt, "edge-toggle");
        assert!(rt.state.query.all, "{key}: the window takes no press");
        rt.update(|s, _| s.query.screen = "home".into());
        rt.frame(1.0);
        drawn_at(&rt, "strip-refused");
    }
    // One that lands under another tab's box is said once that box has closed.
    let mut rt = frame(on(ended_tab()));
    press(&mut rt, "edge-start");
    rt.update(|s, _| strip::answered(s, "edge-alerts", &refused));
    rt.frame(1.0);
    assert!(rt.find("strip-refused").is_none(), "said beside Start");
    press(&mut rt, "strip-cancel");
    drawn_at(&rt, "strip-refused");
    press(&mut rt, "edge-toggle");
    assert!(
        rt.find("strip-refused").is_none(),
        "a press outside ends it"
    );
}

/// A question whose own tab has gone hides no refusal, and does not come back after the next press.
#[test]
fn a_question_with_no_tab_is_over() {
    let reason = "not on this deck".to_string();
    let refused = Ok(Acted::Refused { reason });
    let mut running = ended_tab();
    running["start"] = Value::Null;
    let mut rt = frame(on(ended_tab()));
    press(&mut rt, "edge-start");
    rt.update(|s, _| s.view = view_with(running));
    rt.frame(1.0);
    press(&mut rt, "edge-toggle");
    assert_eq!(rt.state.regions.strip.asking, None);
    rt.update(|s, _| s.regions.strip.asking = Some(strip::Ask::Start));
    rt.update(|s, _| strip::answered(s, "edge-alerts", &refused));
    rt.frame(1.0);
    drawn_at(&rt, "strip-refused");
}

/// Close taken goes to the overview from the closed deck's page, and nowhere from another opened since.
#[test]
fn a_late_close_leaves_the_page_opened_since() {
    let taken = Ok(Acted::Taken {
        location: "/".into(),
    });
    let ended = Query {
        run: Some("C:/work/ended".into()),
        ..Query::default()
    };
    let other = Query {
        run: Some("C:/work/other".into()),
        ..Query::default()
    };
    let mut state = on(ended_tab());
    state.query = ended.clone();
    state.query.screen = "archive".into();
    let mut rt = frame(state);
    press(&mut rt, "edge-close");
    press(&mut rt, "strip-session-confirm");
    // Nor is a section of the archive opened in place.
    rt.update(|s, _| s.query.archive.open.push("questions".into()));
    rt.update(|s, _| strip::answered(s, "edge-close", &taken));
    assert_eq!(rt.state.query, Query::default());

    for opened in [None, Some(other)] {
        let mut state = on(ended_tab());
        state.query = ended.clone();
        let mut rt = frame(state);
        press(&mut rt, "edge-close");
        press(&mut rt, "strip-session-confirm");
        // Neither the toggle nor another box is another page.
        press(&mut rt, "edge-toggle");
        press(&mut rt, "edge-create");
        if let Some(query) = opened.clone() {
            rt.update(|s, _| app::go(s, query));
        }
        rt.update(|s, _| strip::answered(s, "edge-close", &taken));
        assert_eq!(rt.state.query, opened.unwrap_or_default());
    }
}
