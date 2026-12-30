//! rune-deck-ui S17, rune-polish S7: the strip's controls, held in the ⋯ menu at the tab row's right
//! end. Its controls are the view's, Create checks the name as the daemon does before Next, the
//! toggle sets the query, and a create opens the new thread. Every press that posts runs against a
//! scratch daemon, never 4321, and that daemon refuses Start before a spawn.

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

/// archive-page S16 (spec 10): the strip carries Items alone; Archive is the left bar's.
#[test]
fn the_strip_has_no_archive_button() {
    // A view that still carried the old `archive` key must draw no button for it.
    let mut strip = ended_tab();
    strip["archive"] = json!({ "here": false });
    let rt = frame(opened(view_with(strip)));
    assert!(rt.find("strip-archive").is_none());
    assert!(!texts(&rt).iter().any(|t| t == "Archive"));
}

fn view_with(strip: Value) -> View {
    View {
        screen: "home".into(),
        seq: 99,
        regions: [("strip".to_string(), strip)].into_iter().collect(),
    }
}

/// A window showing `view` with the ⋯ menu open.
fn opened(view: View) -> State {
    let mut state = State {
        view,
        ..State::default()
    };
    state.regions.strip.open = true;
    state
}

fn key(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(1.0);
}

/// The centre's width at 1280 with the old right column beside it, measured on rune-polish's base.
const CENTRE_ON_THE_BASE: f32 = 715.0;
/// What the left edge gave up when word tabs took the icon bar's place: 8 px, and the 1 px rule beside it.
const EDGE_GIVES: f32 = 9.0;

/// rune-polish S7 (spec 7): the window has no right column; the centre takes its 144 px and the gap.
#[test]
fn the_window_has_no_right_column() {
    let rt = frame(State {
        view: view_with(ended_tab()),
        ..State::default()
    });
    let centre = drawn_at(&rt, "centre").rect;
    assert_eq!(
        centre[2],
        CENTRE_ON_THE_BASE + 168.0 + EDGE_GIVES,
        "the centre at 1280"
    );
    assert!(rt.find("strip").is_none(), "a closed menu draws no strip");
    assert!(rt.find("strip-toggle").is_none());
}

/// rune-polish S7 (spec 7): ⋯ opens the strip's controls; Escape backs out of Create first, then
/// closes the menu; a press outside closes it too.
#[test]
fn the_menu_toggle_opens_the_menu_and_escape_or_a_press_outside_closes_it() {
    let mut rt = frame(State {
        view: view_with(ended_tab()),
        ..State::default()
    });
    let menu = ["strip-toggle", "strip-create", "strip-alerts"];

    press(&mut rt, "menu-toggle");
    for key in menu {
        assert!(rt.find(key).is_some(), "⋯ shows no {key}");
    }
    let toggle = drawn_at(&rt, "menu-toggle");
    assert_eq!(toggle.role, "button");

    press(&mut rt, "strip-create");
    assert!(rt.find("strip-name").is_some(), "Create asks for a name");
    key(&mut rt, Key::Escape);
    assert!(rt.find("strip-name").is_none(), "Escape takes Create back");
    assert!(
        rt.find("strip-create").is_some(),
        "and leaves the menu open"
    );
    key(&mut rt, Key::Escape);
    for key in menu {
        assert!(rt.find(key).is_none(), "Escape left {key} showing");
    }
    assert!(!rt.state.regions.strip.open);

    press(&mut rt, "menu-toggle");
    assert!(rt.find("strip-create").is_some());
    let [x, y, w, h] = drawn_at(&rt, "centre").rect;
    let (x, y) = (x + w / 3.0, y + h - 8.0);
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0);
    assert!(
        rt.find("strip-create").is_none(),
        "a press outside closes it"
    );
}

/// rune-polish S7 (spec 8, A7): no Items control on home or thread, whatever the view carries.
#[test]
fn items_n_is_gone() {
    for screen in ["home", "thread"] {
        let mut strip = ended_tab();
        strip["items"] = json!({ "count": 3, "here": false });
        let mut view = view_with(strip);
        view.screen = screen.into();
        let mut state = opened(view);
        state.query.screen = screen.into();
        let rt = frame(state);
        assert!(rt.find("strip-create").is_some(), "the menu is open");
        assert!(rt.find("strip-items").is_none(), "{screen} draws Items");
        assert!(
            !texts(&rt).iter().any(|t| t.starts_with("Items")),
            "{screen}"
        );
    }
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
        open: true,
        naming: Some(TextEdit::new(words)),
        ..Local::default()
    }
}

#[test]
fn the_strip_draws_the_views_controls() {
    let shown = texts(&frame(opened(view_with(ended_tab()))));

    for want in ["Open", "Create", "Start", "Close", "Weekly alerts on"] {
        assert!(shown.iter().any(|t| t == want), "no {want:?} in {shown:?}");
    }
    let live = json!({ "all": true, "tab": { "repo": "C:/work/live", "code": "D1" }, "create": {}, "close": false, "alerts": { "weekly": false } });
    let shown = texts(&frame(opened(view_with(live))));
    assert!(shown.iter().any(|t| t == "All"), "{shown:?}");
    assert!(shown.iter().any(|t| t == "Weekly alerts off"), "{shown:?}");
    assert!(
        !shown.iter().any(|t| t == "Start" || t == "Close"),
        "a live tab has neither: {shown:?}"
    );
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
    let mut rt = frame(opened(view_with(ended_tab())));
    press(&mut rt, "strip-create");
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
fn the_toggle_flips_the_scope() {
    let mut rt = frame(State {
        view: view_with(ended_tab()),
        ..State::default()
    });

    press(&mut rt, "menu-toggle");
    press(&mut rt, "strip-toggle");

    let mut all = false;
    rt.update(|s, _| all = s.query.all);
    assert!(all, "Open pressed lists everything");
    assert!(
        rt.find("strip-toggle").is_none(),
        "the choice closes the menu"
    );
    press(&mut rt, "menu-toggle");
    press(&mut rt, "strip-toggle");
    rt.update(|s, _| all = s.query.all);
    assert!(!all, "and pressed again, the queue alone");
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
    assert!(
        !state.regions.strip.open,
        "a press that posts closes the menu"
    );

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
fn a_refused_create_keeps_the_name_beside_the_reason() {
    let mut state = State::default();
    state.regions.strip = naming("Fix the kettle");
    state.regions.strip.next();
    // The Create press closed the menu.
    state.regions.strip.open = false;

    let refused = Ok(Acted::Refused {
        reason: "Create opens a thread on a repository the deck knows".into(),
    });
    strip::answered(&mut state, "strip-confirm", &refused);

    assert_eq!(state.query.screen, "home");
    let local = &state.regions.strip;
    assert!(local.open, "a refusal opens the menu again, so it is read");
    assert_eq!(
        local.naming.as_ref().map(|edit| edit.text.as_str()),
        Some("Fix the kettle")
    );
    assert!(
        local
            .refused
            .as_deref()
            .is_some_and(|r| r.contains("deck knows"))
    );

    strip::answered(&mut state, "strip-confirm", &Err(Error::Status(500)));
    assert!(
        state.regions.strip.refused.is_some(),
        "an unreachable deck is said too"
    );
}

#[test]
fn start_asks_first_and_a_refusal_is_said_in_the_decks_words() {
    let mut state = State::default();

    strip::session(&mut state, strip::Ask::Start, "C:/work/ended");
    assert_eq!(state.regions.strip.asking, Some(strip::Ask::Start));
    assert!(
        !state.pending.is_sent("strip-start"),
        "the first press asks"
    );
    strip::session(&mut state, strip::Ask::Start, "C:/work/ended");
    assert!(state.pending.is_sent("strip-start"), "the Confirm posts");

    let taken = Ok(Acted::Taken {
        location:
            "/?run=C%3A%2Fwork%2Fended&sessionRefused=starting%20a%20session%20is%20turned%20off"
                .into(),
    });
    strip::answered(&mut state, "strip-start", &taken);
    assert_eq!(
        state.regions.strip.refused.as_deref(),
        Some("starting a session is turned off")
    );
    assert!(state.regions.strip.open, "and the menu shows it");
}

/// rune-polish S7: a Close confirmed closes the menu; an Alerts refusal opens it again to say so,
/// and an answer to another region's post leaves it shut.
#[test]
fn a_confirmed_close_shuts_the_menu_and_a_refused_alerts_reopens_it() {
    let mut state = State::default();
    state.regions.strip.open = true;
    strip::session(&mut state, strip::Ask::Close, "C:/work/ended");
    assert!(state.regions.strip.open, "the first press only asks");
    strip::session(&mut state, strip::Ask::Close, "C:/work/ended");
    assert!(!state.regions.strip.open, "the Confirm posts and closes");

    let refused = Ok(Acted::Refused {
        reason: "alerts are read-only here".into(),
    });
    strip::answered(&mut state, "strip-alerts", &refused);
    assert!(state.regions.strip.open);
    assert_eq!(
        state.regions.strip.refused.as_deref(),
        Some("alerts are read-only here")
    );

    // Shut again with those words still kept, another region's answer must not reopen it.
    state.regions.strip.open = false;
    strip::answered(&mut state, "add-deck-add", &refused);
    assert!(!state.regions.strip.open, "another region's refusal");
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

    // rune-polish S7 (spec 7, L5): the same Create, reached through ⋯.
    press(&mut rt, "menu-toggle");
    press(&mut rt, "strip-create");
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

/// deck-message-events S8 (spec 7, E22): the window pauses a running deck and resumes a paused one through ⋯,
/// drawing the deck's own view each time.
#[test]
fn the_window_pauses_the_deck_and_resumes_it() {
    let deck = support::Scratch::start();
    let client = Arc::new(support::client_for(&deck));
    let read = || client.view(&Query::default()).expect("the deck's view");
    let mut state = opened(read());
    state.pending.deck = Some(client.clone());
    let mut rt = frame(state);
    let paused = |rt: &Runtime<State>| texts(rt).iter().any(|t| t.starts_with("Deck paused since"));
    assert!(texts(&rt).iter().any(|t| t == "Pause deck"));
    assert!(!paused(&rt), "a running deck says no pause");

    for (now_paused, offers) in [(true, "Resume deck"), (false, "Pause deck")] {
        press(&mut rt, "strip-pause");
        assert!(!rt.state.regions.strip.open, "the press closes the menu");
        let deadline = Instant::now() + Duration::from_secs(10);
        while read().regions["strip"]["pause"].is_null() == now_paused {
            assert!(Instant::now() < deadline, "the deck never took {offers:?}");
            std::thread::sleep(Duration::from_millis(20));
        }
        while rt.state.pending.is_sent("strip-pause") {
            assert!(Instant::now() < deadline, "the press never answered");
            rt.update(|s, tx| {
                app::poll(s, 0.0, tx);
            });
        }
        rt.update(|s, _| s.view = read());
        rt.frame(0.0);
        press(&mut rt, "menu-toggle");
        rt.frame(1.0);
        assert_eq!(paused(&rt), now_paused);
        assert!(texts(&rt).iter().any(|t| t == offers), "{:?}", texts(&rt));
    }
}

/// The line counts from the pause's own time, and a refused press opens the menu again to say why.
#[test]
fn a_pause_says_since_when_and_a_refusal_is_said() {
    let mut strip = ended_tab();
    strip["pause"] = json!({ "at": "2020-01-01T00:00:00.000Z" });
    let mut rt = frame(opened(view_with(strip)));
    let shown = texts(&rt);
    let line = shown.iter().find(|t| t.starts_with("Deck paused since"));
    let line = line.unwrap_or_else(|| panic!("no pause in {shown:?}"));
    let ago = line.trim_start_matches("Deck paused since ");
    assert!(
        ago.contains('d') && ago.ends_with("h ago"),
        "years ago, in days: {line}"
    );
    let height = |words: &str| {
        let drawn = rt.elements().into_iter();
        let mut drawn = drawn.filter(|e| e.text.as_deref() == Some(words));
        drawn.next().expect("drawn").rect[3]
    };
    assert!(
        height(line) > 1.5 * height("Weekly alerts on"),
        "a line wider than the menu wraps inside it"
    );

    press(&mut rt, "strip-pause");
    let refused = Ok(Acted::Refused {
        reason: "the pause is on or off".into(),
    });
    rt.update(|s, _| strip::answered(s, "strip-pause", &refused));
    rt.frame(1.0);
    assert!(texts(&rt).iter().any(|t| t == "the pause is on or off"));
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
fn strip_look() {
    let mut rt = frame(opened(view_with(ended_tab())));
    rt.frame(1.0);
    let keys = [
        "strip-toggle",
        "strip-create",
        "strip-start",
        "strip-close",
        "strip-alerts",
    ];
    let k = pilot_deck::theme::tokens(true);
    let states = [
        k.state.waiting,
        k.state.pilot,
        k.state.resolved,
        k.state.unacknowledged,
    ];
    let first = drawn_at(&rt, keys[0]);
    for key in keys {
        let e = drawn_at(&rt, key);
        assert_eq!(e.rect[0], first.rect[0], "{key} is not on the column's x");
        assert_eq!(e.rect[2], first.rect[2], "{key} is not the column's width");
        assert_eq!(e.radius, pilot_deck::theme::radius::button, "{key} radius");
        assert!(
            states.iter().all(|s| e.fill != *s),
            "{key} is filled with a state colour: {:?}",
            e.fill
        );
        let (tint, cursor) = hover_of(&mut rt, key);
        assert!(tint > 0.0, "{key} has no hover colour");
        assert_eq!(cursor, rune::Cursor::Pointer, "{key} cursor");
    }
}

#[test]
fn a_disabled_strip_button_does_not_hover() {
    let mut rt = frame(opened(view_with(ended_tab())));
    press(&mut rt, "strip-create");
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

#[test]
fn alerts_switch() {
    let mut seen = vec![];
    for weekly in [true, false] {
        let mut strip = ended_tab();
        strip["alerts"]["weekly"] = json!(weekly);
        let rt = frame(opened(view_with(strip)));
        let e = drawn_at(&rt, "strip-alerts");
        assert_eq!(e.role, "switch");
        let tree = rt.accessibility_json().to_string();
        let words = if weekly {
            "Weekly alerts on"
        } else {
            "Weekly alerts off"
        };
        let state = if weekly {
            "\"checked\""
        } else {
            "\"unchecked\""
        };
        assert!(tree.contains(words), "the words say {words}");
        assert!(tree.contains(state), "the switch is {state}: {tree}");
        let k = pilot_deck::theme::tokens(true);
        let coloured = [
            k.state.waiting,
            k.state.pilot,
            k.state.unacknowledged,
            k.accent.blue,
            k.accent.red,
            k.accent.green,
            k.accent.yellow,
        ];
        assert!(
            coloured.iter().all(|c| e.fill != *c),
            "coloured: {:?}",
            e.fill
        );
        seen.push(e.fill);
    }
    assert_eq!(
        seen[0], seen[1],
        "the switch's colour changes with its state"
    );
}

#[test]
fn boxed_buttons_stay_inside_their_box_and_a_disabled_one_is_dimmed() {
    let mut rt = frame(opened(view_with(ended_tab())));
    press(&mut rt, "strip-start");
    let inside = |rt: &Runtime<State>, boxed: &str, keys: &[&str]| {
        let b = drawn_at(rt, boxed).rect;
        for key in keys {
            let r = drawn_at(rt, key).rect;
            assert!(
                r[0] >= b[0] && r[0] + r[2] <= b[0] + b[2] + 0.5,
                "{key} {r:?} overhangs {boxed} {b:?}"
            );
        }
    };
    // The asking box has no key of its own: the strip column is the bound.
    inside(&rt, "strip", &["strip-start-confirm"]);
    rt.update(|s, _| {
        s.regions.strip.cancel();
        s.regions.strip.naming = Some(TextEdit::new("no/slashes"));
    });
    rt.frame(1.0);
    inside(&rt, "strip-create-group", &["strip-next", "strip-cancel"]);
    let next = drawn_at(&rt, "strip-next");
    assert!(next.opacity < 1.0, "a disabled Next looks live");
    rt.update(|s, _| s.regions.strip.naming = Some(TextEdit::new("fine")));
    rt.frame(1.0);
    assert_eq!(drawn_at(&rt, "strip-next").opacity, 1.0);
}
